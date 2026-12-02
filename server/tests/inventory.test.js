const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('migrations enforce staff signup, atomic movements, safe retries and stale-count rejection', async () => {
  const db = new PGlite();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
      CREATE PUBLICATION supabase_realtime;`);
    await db.exec('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated');
    for (const file of ['001_initial_schema.sql', '002_inventory_integrity.sql']) {
      // Embedded Postgres has gen_random_uuid built in. Supabase installs pgcrypto as well.
      const sql = readFileSync(join(__dirname, '../../supabase/migrations', file), 'utf8');
      await db.exec(sql.replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";', ''));
    }
    const user = await one(`INSERT INTO auth.users VALUES(gen_random_uuid(),'{"role":"manager"}') RETURNING id`);
    const actor = { userId: user.id, role: 'staff', email: 'test@example.invalid' };
    assert.equal((await one('SELECT role FROM user_profiles')).role, 'staff');
    assert.equal((await one("SELECT has_column_privilege('authenticated','user_profiles','role','UPDATE') AS ok")).ok, false);
    assert.equal((await one("SELECT has_column_privilege('authenticated','user_profiles','full_name','UPDATE') AS ok")).ok, true);
    assert.equal((await one("SELECT has_table_privilege('authenticated','deliveries','UPDATE') AS ok")).ok, false);
    const wh = (await one("INSERT INTO warehouses(name) VALUES('A') RETURNING id")).id;
    async function makeProduct(sku, opening) {
      const fields = { sku, name: sku, category: 'Test', unit_of_measure: 'pcs', reorder_threshold: 4 };
      return (await one('SELECT * FROM create_inventory_product($1,$2,$3,$4)', [fields,opening,wh,actor])).id;
    }
    const ids = [await makeProduct('A',5), await makeProduct('B',5)].sort();
    const lines = ids.map((product_id, i) => ({ product_id, quantity: i ? 6 : 2 }));
    const doc = (await one("SELECT create_inventory_document('delivery',$1,'order',$2,$3) AS doc", [wh,JSON.stringify(lines),actor])).doc;
    await db.query("UPDATE deliveries SET status='ready' WHERE id=$1",[doc.id]);
    const validate = () => one("SELECT validate_inventory_document('delivery',$1,$2)",[doc.id,actor]);
    await assert.rejects(validate, /Insufficient stock/);
    assert.deepEqual((await db.query('SELECT quantity FROM stock_levels')).rows.map(r=>r.quantity), [5,5]);
    assert.equal((await one('SELECT status FROM deliveries')).status, 'ready');
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory_events WHERE action='STOCK_DELIVERY'")).n,0);
    await db.query('UPDATE delivery_items SET quantity=2 WHERE quantity=6');
    await validate();
    await validate();
    assert.deepEqual((await db.query('SELECT quantity FROM stock_levels')).rows.map(r=>r.quantity), [3,3]);
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory_events WHERE action='STOCK_DELIVERY'")).n,2);
    const adj = await one('INSERT INTO adjustments(product_id,warehouse_id,recorded_qty,physical_qty) VALUES($1,$2,5,2) RETURNING id',[ids[0],wh]);
    await assert.rejects(one('SELECT approve_stock_count($1,$2)',[adj.id,actor]), /Stock changed/);
    assert.equal((await one('SELECT status FROM adjustments')).status,'pending_approval');
    assert.equal((await one('SELECT inventory_dashboard() AS kpi')).kpi.low_stock_items,2);
    const receipt = (await one("SELECT create_inventory_document('receipt',$1,'supplier',$2,$3) AS doc",
      [wh,JSON.stringify([{ product_id: ids[0], quantity: 3 }]),actor])).doc;
    await db.query("UPDATE receipts SET status='ready' WHERE id=$1", [receipt.id]);
    await one("SELECT validate_inventory_document('receipt',$1,$2)",[receipt.id,actor]);
    const fresh = await one('INSERT INTO adjustments(product_id,warehouse_id,recorded_qty,physical_qty) VALUES($1,$2,6,2) RETURNING id',[ids[0],wh]);
    await one('SELECT approve_stock_count($1,$2)',[fresh.id,actor]);
    assert.equal((await one('SELECT quantity FROM stock_levels WHERE product_id=$1',[ids[0]])).quantity,2);
    assert.equal((await one('SELECT status FROM adjustments WHERE id=$1',[fresh.id])).status,'approved');
  } finally { await db.close(); }
});
