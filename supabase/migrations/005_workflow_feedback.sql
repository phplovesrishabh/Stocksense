BEGIN;
ALTER TABLE public.user_profiles ADD COLUMN requested_at timestamptz;

CREATE FUNCTION public.stamp_membership_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.membership='pending' AND OLD.membership IS DISTINCT FROM 'pending' THEN
    NEW.requested_at := now();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_membership_request BEFORE UPDATE OF membership ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.stamp_membership_request();

CREATE FUNCTION public.my_pending_request() RETURNS TABLE(manager_name text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT m.full_name,p.requested_at FROM user_profiles p LEFT JOIN user_profiles m ON m.id=p.requested_manager
  WHERE p.id=auth.uid() AND p.membership='pending'
$$;

CREATE FUNCTION public.withdraw_membership_request() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  UPDATE user_profiles SET membership='new', team_id=NULL, member_code=NULL, requested_manager=NULL, requested_at=NULL
  WHERE id=auth.uid() AND membership='pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Your request is no longer pending'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.my_pending_request(),public.withdraw_membership_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_pending_request(),public.withdraw_membership_request() TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_inventory_document(kind text, doc_id uuid, actor jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE doc jsonb; movement record; delta int; wh uuid; headers text; items text; available int;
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
      SELECT quantity INTO available FROM stock_levels
        WHERE product_id=movement.id AND warehouse_id=wh FOR UPDATE;
      available := coalesce(available,0);
      IF available < delta THEN
        RAISE EXCEPTION 'Insufficient stock for %: requested %, available %', movement.sku,delta,available
          USING ERRCODE='PT422', DETAIL=jsonb_build_object('productId',movement.id,'sku',movement.sku,
            'requested',delta,'available',available)::text;
      END IF;
      UPDATE stock_levels SET quantity=quantity-delta WHERE product_id=movement.id AND warehouse_id=wh;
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

NOTIFY pgrst,'reload schema';
COMMIT;
