BEGIN;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO user_profiles(id, full_name, role)
  VALUES (NEW.id, coalesce(NEW.raw_user_meta_data->>'full_name',''), 'staff')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END $$;

REVOKE UPDATE ON public.user_profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE(full_name) ON public.user_profiles TO authenticated;
-- Operational writes go through the API so browser sessions cannot skip workflow checks.
REVOKE INSERT, UPDATE, DELETE ON public.receipts, public.deliveries, public.receipt_items,
  public.delivery_items, public.adjustments, public.stock_levels FROM PUBLIC, anon, authenticated;

CREATE TABLE public.inventory_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action text NOT NULL,
  actor jsonb NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.inventory_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.inventory_events TO service_role;
CREATE INDEX inventory_events_time ON public.inventory_events(created_at DESC);

CREATE FUNCTION public.create_inventory_document(kind text, warehouse uuid, reference text, lines jsonb, actor jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE doc jsonb;
BEGIN
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) = 0 THEN
    RAISE EXCEPTION 'At least one product line is required';
  END IF;
  IF kind = 'receipt' THEN
    INSERT INTO receipts(warehouse_id,supplier_name,created_by) VALUES(warehouse,reference,(actor->>'userId')::uuid)
      RETURNING to_jsonb(receipts.*) INTO doc;
    INSERT INTO receipt_items(receipt_id,product_id,quantity)
      SELECT (doc->>'id')::uuid, x.product_id,x.quantity FROM jsonb_to_recordset(lines) x(product_id uuid,quantity int);
  ELSIF kind = 'delivery' THEN
    INSERT INTO deliveries(warehouse_id,customer_ref,created_by) VALUES(warehouse,reference,(actor->>'userId')::uuid)
      RETURNING to_jsonb(deliveries.*) INTO doc;
    INSERT INTO delivery_items(delivery_id,product_id,quantity)
      SELECT (doc->>'id')::uuid,x.product_id,x.quantity FROM jsonb_to_recordset(lines) x(product_id uuid,quantity int);
  ELSE RAISE EXCEPTION 'Invalid document type';
  END IF;
  RETURN doc;
END $$;

CREATE FUNCTION public.validate_inventory_document(kind text, doc_id uuid, actor jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE doc jsonb; movement record; delta int; wh uuid; headers text; items text;
BEGIN
  IF kind = 'receipt' THEN headers := 'receipts'; items := 'receipt_items';
  ELSIF kind = 'delivery' THEN headers := 'deliveries'; items := 'delivery_items';
  ELSE RAISE EXCEPTION 'Invalid document type'; END IF;
  EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE id=$1 FOR UPDATE', headers) INTO doc USING doc_id;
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

CREATE FUNCTION public.approve_stock_count(doc_id uuid, actor jsonb) RETURNS adjustments
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE adj adjustments;
BEGIN
  SELECT * INTO adj FROM adjustments WHERE id=doc_id FOR UPDATE;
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

CREATE FUNCTION public.create_inventory_product(fields jsonb, opening int, warehouse uuid, actor jsonb) RETURNS products
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p products;
BEGIN
  INSERT INTO products(name,sku,category,unit_of_measure,reorder_threshold,created_by)
    VALUES(fields->>'name',fields->>'sku',fields->>'category',fields->>'unit_of_measure',(fields->>'reorder_threshold')::int,(actor->>'userId')::uuid)
    RETURNING * INTO p;
  IF opening>0 OR warehouse IS NOT NULL THEN
    INSERT INTO stock_levels(product_id,warehouse_id,quantity) VALUES(p.id,warehouse,opening);
  END IF;
  INSERT INTO inventory_events(action,actor,details) VALUES('PRODUCT_CREATED',actor,
    jsonb_build_object('productId',p.id,'sku',p.sku,'name',p.name,'warehouseId',warehouse,'quantityDelta',opening));
  RETURN p;
END $$;

CREATE FUNCTION public.inventory_dashboard() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  WITH totals AS (SELECT p.id,p.reorder_threshold,coalesce(sum(s.quantity),0) AS qty FROM products p
    LEFT JOIN stock_levels s ON s.product_id=p.id GROUP BY p.id)
  SELECT jsonb_build_object('total_products',count(*),'out_of_stock_items',count(*) FILTER(WHERE qty=0),
    'low_stock_items',count(*) FILTER(WHERE qty>0 AND qty<=reorder_threshold),
    'pending_receipts',(SELECT count(*) FROM receipts WHERE status IN ('draft','waiting','ready')),
    'pending_deliveries',(SELECT count(*) FROM deliveries WHERE status IN ('draft','waiting','ready'))) FROM totals;
$$;

DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND tablename='products') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  END IF;
END $$;

REVOKE ALL ON FUNCTION create_inventory_document(text,uuid,text,jsonb,jsonb), validate_inventory_document(text,uuid,jsonb),
  approve_stock_count(uuid,jsonb),create_inventory_product(jsonb,int,uuid,jsonb), inventory_dashboard() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION create_inventory_document(text,uuid,text,jsonb,jsonb), validate_inventory_document(text,uuid,jsonb),
  approve_stock_count(uuid,jsonb),create_inventory_product(jsonb,int,uuid,jsonb), inventory_dashboard() TO service_role;
COMMIT;
