BEGIN;

-- Existing accounts and records keep their shared workspace. New managers own independent workspaces.
ALTER TABLE user_profiles ADD COLUMN team_id uuid, ADD COLUMN member_code text CHECK(member_code ~ '^[0-9]{4}$'),
  ADD COLUMN membership text NOT NULL DEFAULT 'new' CHECK(membership IN ('new','confirm','pending','active','declined')),
  ADD COLUMN requested_manager uuid REFERENCES user_profiles(id) ON DELETE SET NULL;
UPDATE user_profiles SET team_id='00000000-0000-4000-8000-000000000001', membership='active';
WITH numbered AS (SELECT id,row_number() OVER(ORDER BY id)-1 AS n FROM user_profiles)
UPDATE user_profiles p SET member_code=CASE WHEN n<10000 THEN lpad(n::text,4,'0') ELSE 'capacity exceeded' END
FROM numbered WHERE numbered.id=p.id;
ALTER TABLE user_profiles ADD UNIQUE(team_id,member_code);
CREATE INDEX profiles_manager_requests ON user_profiles(requested_manager,membership);

CREATE FUNCTION active_team() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT team_id FROM user_profiles WHERE id=auth.uid() AND membership='active'
$$;
CREATE FUNCTION public.manager_directory() RETURNS TABLE(manager_id uuid,display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT id,full_name FROM user_profiles WHERE role='manager' AND membership='active' ORDER BY full_name,id
$$;

CREATE FUNCTION begin_membership(choice text,manager_id uuid DEFAULT NULL,join_code text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE me user_profiles; target uuid; allocated text;
BEGIN
 SELECT * INTO STRICT me FROM user_profiles WHERE id=auth.uid() FOR UPDATE;
 IF me.membership IN ('confirm','pending','active') THEN RETURN; END IF;
 IF choice='manager' THEN target:=me.id;
 ELSIF choice='staff' THEN
   SELECT team_id INTO target FROM user_profiles WHERE id=manager_id AND role='manager' AND membership='active';
   IF target IS NULL OR NOT EXISTS(SELECT FROM user_profiles WHERE team_id=target AND membership='active' AND member_code=join_code)
   THEN RAISE EXCEPTION 'Select an active manager and enter a current code from their team'; END IF;
 ELSE RAISE EXCEPTION 'Choose Manager or Staff'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(target::text,0));
 SELECT lpad(n::text,4,'0') INTO allocated FROM generate_series(0,9999) n
 WHERE NOT EXISTS(SELECT FROM user_profiles WHERE team_id=target AND member_code=lpad(n::text,4,'0'))
 ORDER BY random() LIMIT 1;
 IF allocated IS NULL THEN RAISE EXCEPTION 'All four-digit codes in this team are in use'; END IF;
 UPDATE user_profiles SET team_id=target,member_code=allocated,role=choice,
  requested_manager=CASE WHEN choice='staff' THEN manager_id END,
  membership=CASE WHEN choice='staff' THEN 'pending' ELSE 'confirm' END WHERE id=me.id;
END $$;
CREATE FUNCTION confirm_manager_code(code text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE user_profiles SET membership='active' WHERE id=auth.uid() AND membership='confirm' AND role='manager' AND member_code=code;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enter your generated four-digit code'; END IF;
END $$;
CREATE FUNCTION membership_requests() RETURNS TABLE(applicant uuid,display_name text, email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT p.id,p.full_name,u.email::text FROM user_profiles p JOIN auth.users u ON u.id=p.id JOIN user_profiles m ON m.id=p.requested_manager
 WHERE m.id=auth.uid() AND m.role='manager' AND m.membership='active' AND p.team_id=m.team_id AND p.membership='pending' ORDER BY p.created_at,p.id
$$;
CREATE FUNCTION review_membership(applicant uuid,accept boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE user_profiles p SET membership=CASE WHEN accept THEN 'active' ELSE 'declined' END,
 team_id=CASE WHEN accept THEN p.team_id END,member_code=CASE WHEN accept THEN p.member_code END
 FROM user_profiles m WHERE m.id=auth.uid() AND m.membership='active' AND m.role='manager' AND p.id=applicant
 AND p.requested_manager=m.id AND p.team_id=m.team_id AND p.membership='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'This request is no longer pending'; END IF;
END $$;
REVOKE ALL ON FUNCTION begin_membership(text,uuid,text),confirm_manager_code(text),membership_requests(),review_membership(uuid,boolean),active_team() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION begin_membership(text,uuid,text),confirm_manager_code(text),membership_requests(),review_membership(uuid,boolean),active_team() TO authenticated;
GRANT EXECUTE ON FUNCTION manager_directory() TO anon,authenticated;

-- Browser roles may read permitted rows and edit their own display name. All operational writes use the API.
REVOKE ALL ON user_profiles FROM PUBLIC,anon,authenticated;
GRANT SELECT,UPDATE(full_name) ON user_profiles TO authenticated;
DROP POLICY auth_users_read_profiles ON user_profiles;
CREATE POLICY read_own_team ON user_profiles FOR SELECT TO authenticated USING(id=auth.uid() OR (team_id=active_team() AND membership='active'));

CREATE FUNCTION api_team() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (nullif(current_setting('request.headers',true),'')::jsonb->>'x-stocksense-team')::uuid
$$;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['warehouses','products','stock_levels','receipts','receipt_items','deliveries','delivery_items','adjustments','inventory_events'] LOOP
  EXECUTE format('ALTER TABLE %I ADD COLUMN team_id uuid NOT NULL DEFAULT %L',t,'00000000-0000-4000-8000-000000000001');
  EXECUTE format('ALTER TABLE %I ALTER COLUMN team_id SET DEFAULT api_team()',t);
  EXECUTE format('CREATE INDEX ON %I(team_id)',t);
  EXECUTE format('CREATE POLICY team_boundary ON %I AS RESTRICTIVE TO authenticated USING(team_id=active_team()) WITH CHECK(false)',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,anon,authenticated',t);
  IF t<>'inventory_events' THEN EXECUTE format('GRANT SELECT ON %I TO authenticated',t); END IF;
 END LOOP;
END $$;
ALTER TABLE products DROP CONSTRAINT products_sku_key, ADD UNIQUE(team_id,sku);
-- Replace the existing foreign keys under the same names so PostgREST embeds remain unambiguous.
DO $$ DECLARE rel record; parent text; BEGIN
 FOREACH parent IN ARRAY ARRAY['products','warehouses','receipts','deliveries'] LOOP
   EXECUTE format('ALTER TABLE %I ADD UNIQUE(team_id,id)',parent);
 END LOOP;
 FOR rel IN SELECT c.conname,c.conrelid::regclass child,c.confrelid::regclass parent,a.attname col,c.confdeltype
 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
 WHERE c.contype='f' AND c.confrelid IN ('products'::regclass,'warehouses'::regclass,'receipts'::regclass,'deliveries'::regclass) LOOP
   EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I FOREIGN KEY(team_id,%I) REFERENCES %s(team_id,id) ON DELETE %s',
   rel.child,rel.conname,rel.conname,rel.col,rel.parent,CASE WHEN rel.confdeltype='c' THEN 'CASCADE' ELSE 'RESTRICT' END);
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.validate_inventory_document(kind text, doc_id uuid, actor jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE doc jsonb; movement record; delta int; wh uuid; headers text; items text;
BEGIN
  IF kind = 'receipt' THEN headers := 'receipts'; items := 'receipt_items';
  ELSIF kind = 'delivery' THEN headers := 'deliveries'; items := 'delivery_items';
  ELSE RAISE EXCEPTION 'Invalid document type'; END IF;
  EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE id=$1 AND team_id=api_team() FOR UPDATE', headers) INTO doc USING doc_id;
  IF doc IS NULL THEN RAISE EXCEPTION 'Document not found' USING ERRCODE='PT404'; END IF;
  IF doc->>'status' = 'done' THEN RETURN doc; END IF;
  IF doc->>'status' <> 'ready' THEN RAISE EXCEPTION 'Document must be ready' USING ERRCODE='PT409'; END IF;
  wh := (doc->>'warehouse_id')::uuid;
  FOR movement IN EXECUTE format('SELECT p.id,p.sku,p.name,sum(i.quantity) AS qty
      FROM %I i JOIN products p ON p.id=i.product_id WHERE i.%I=$1 GROUP BY p.id ORDER BY p.id',items,kind||'_id') USING doc_id
  LOOP
    delta := movement.qty;
    IF kind='receipt' THEN
      INSERT INTO stock_levels(product_id,warehouse_id,quantity) VALUES(movement.id,wh,delta)
      ON CONFLICT(product_id,warehouse_id) DO UPDATE SET quantity=stock_levels.quantity+excluded.quantity;
    ELSE
      UPDATE stock_levels SET quantity=quantity-delta WHERE product_id=movement.id AND warehouse_id=wh AND quantity>=delta;
      IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient stock for %',movement.sku USING ERRCODE='PT422'; END IF;
      delta := -delta;
    END IF;
    INSERT INTO inventory_events(action,actor,details) VALUES('STOCK_'||upper(kind),actor,
      jsonb_build_object(kind||'Id',doc_id,'warehouseId',wh,'productId',movement.id,'productSku',movement.sku,
        'productName',movement.name,'quantityDelta',delta,'supplierName',doc->>'supplier_name','customerRef',doc->>'customer_ref'));
  END LOOP;
  IF movement.id IS NULL THEN RAISE EXCEPTION 'Document has no items'; END IF;
  EXECUTE format('UPDATE %I d SET status=''done'',validated_at=now(),validated_by=$2 WHERE id=$1 RETURNING to_jsonb(d)',headers)
    INTO doc USING doc_id,(actor->>'userId')::uuid;
  RETURN doc;
END $$;

CREATE OR REPLACE FUNCTION public.approve_stock_count(doc_id uuid, actor jsonb) RETURNS adjustments
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE adj adjustments;
BEGIN
  SELECT * INTO adj FROM adjustments WHERE id=doc_id AND team_id=api_team() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment not found' USING ERRCODE='PT404'; END IF;
  IF adj.status='approved' THEN RETURN adj; END IF;
  IF adj.status <> 'pending_approval' THEN RAISE EXCEPTION 'Adjustment already reviewed' USING ERRCODE='PT409'; END IF;
  INSERT INTO stock_levels(product_id,warehouse_id,quantity) VALUES(adj.product_id,adj.warehouse_id,0)
    ON CONFLICT(product_id,warehouse_id) DO NOTHING;
  UPDATE stock_levels SET quantity=adj.physical_qty WHERE product_id=adj.product_id AND warehouse_id=adj.warehouse_id AND quantity=adj.recorded_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock changed since the count. Submit a fresh count.' USING ERRCODE='PT409'; END IF;
  UPDATE adjustments SET status='approved',reviewed_at=now(),reviewed_by=(actor->>'userId')::uuid
    WHERE id=doc_id RETURNING * INTO adj;
  INSERT INTO inventory_events(action,actor,details) VALUES('STOCK_ADJUSTMENT_APPROVED',actor,
    jsonb_build_object('adjustmentId',adj.id,'productId',adj.product_id,'warehouseId',adj.warehouse_id,'delta',adj.delta,'quantityDelta',adj.delta));
  RETURN adj;
END $$;

CREATE OR REPLACE FUNCTION public.inventory_dashboard() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH totals AS (SELECT p.id,p.reorder_threshold,coalesce(sum(s.quantity),0) AS qty FROM products p
    LEFT JOIN stock_levels s ON s.product_id=p.id WHERE p.team_id=api_team() GROUP BY p.id)
  SELECT jsonb_build_object('total_products',count(*),'out_of_stock_items',count(*) FILTER(WHERE qty=0),
    'low_stock_items',count(*) FILTER(WHERE qty>0 AND qty<=reorder_threshold),
    'pending_receipts',(SELECT count(*) FROM receipts WHERE team_id=api_team() AND status IN ('draft','waiting','ready')),
    'pending_deliveries',(SELECT count(*) FROM deliveries WHERE team_id=api_team() AND status IN ('draft','waiting','ready'))) FROM totals;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
