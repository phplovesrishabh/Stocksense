const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('public signup, inline activation, approval and isolation across two workspaces', async () => {
  const db = new PGlite();
  const rows = async (sql,args=[]) => (await db.query(sql,args)).rows;
  const first = async (sql,args) => (await rows(sql,args))[0];
  const as = async id => {
    await db.exec('RESET ROLE');
    await rows("SELECT set_config('test.uid',$1,false)",[id]);
    await db.exec('SET ROLE authenticated');
  };
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb, email text);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.uid',true),'')::uuid$$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE PUBLICATION supabase_realtime;`);
    for (const file of ['001_initial_schema.sql','002_inventory_integrity.sql','003_public_teams.sql','004_staff_management.sql','005_workflow_feedback.sql']) {
      if (file.startsWith('003')) {
        await db.exec(`INSERT INTO auth.users VALUES ('00000000-0000-0000-0000-000000000010','{}','legacy@test.invalid');
          INSERT INTO warehouses(name) VALUES('Original warehouse');
          INSERT INTO products(name,sku,category) VALUES('Original product','SAME','Test');`);
      }
      await db.exec(fs.readFileSync(path.join(__dirname,'../../supabase/migrations',file),'utf8')
        .replace('CREATE EXTENSION IF NOT EXISTS "pgcrypto";',''));
    }
    await as('00000000-0000-0000-0000-000000000010');
    assert.equal((await first('SELECT name FROM warehouses')).name,'Original warehouse');
    assert.match((await first('SELECT member_code FROM user_profiles')).member_code,/^\d{4}$/);
    await db.exec('RESET ROLE');
    const people = await rows(`INSERT INTO auth.users SELECT gen_random_uuid(),jsonb_build_object('full_name','User '||n), 'user'||n||'@test.invalid'
      FROM generate_series(1,4) n RETURNING id`);
    const [a,b,c,d] = people.map(p=>p.id);
    async function code(id) { return (await first('SELECT member_code FROM user_profiles WHERE id=$1',[id])).member_code; }
    for (const id of [a,b]) {
      await as(id);
      await rows("SELECT begin_membership('manager')");
      assert.equal((await first('SELECT active_team() AS t')).t,null);
      const key = await code(id);
      assert.match(key,/^\d{4}$/);
      await assert.rejects(rows("SELECT confirm_manager_code('oops')"));
      await rows('SELECT confirm_manager_code($1)',[key]);
    }
    assert.equal((await rows('SELECT * FROM manager_directory()')).length,2);
    await as(a); const ac = await code(a);
    await as(c); await rows("SELECT begin_membership('staff',$1,$2)",[a,ac]);
    assert.equal((await first('SELECT active_team() AS t')).t,null);
    const pending = await first('SELECT * FROM my_pending_request()');
    assert.ok(pending.manager_name && pending.requested_at);
    await rows('SELECT withdraw_membership_request()');
    assert.equal((await rows('SELECT * FROM my_pending_request()')).length,0);
    await as(a); assert.equal((await rows('SELECT * FROM membership_requests()')).length,0);
    await as(c); await rows("SELECT begin_membership('staff',$1,$2)",[a,ac]);
    await as(b); assert.equal((await rows('SELECT * FROM membership_requests()')).length,0);
    await assert.rejects(rows('SELECT review_membership($1,true)',[c]));
    await as(a); assert.equal((await first('SELECT * FROM membership_requests()')).applicant,c);
    await rows('SELECT review_membership($1,true)',[c]);
    await as(c); assert.equal((await first('SELECT active_team() AS t')).t,a);
    const cc=await code(c); assert.notEqual(cc,ac);
    await as(d); await rows("SELECT begin_membership('staff',$1,$2)",[a,cc]);
    await as(a); await rows('SELECT review_membership($1,false)',[d]);
    await as(d); assert.equal((await first('SELECT membership FROM user_profiles WHERE id=$1',[d])).membership,'declined');
    await db.exec('RESET ROLE');
    let warehouse;
    for(const team of [a,b]) {
      await rows("SELECT set_config('request.headers',$1,false)",[JSON.stringify({'x-stocksense-team':team})]);
      const wh=await first("INSERT INTO warehouses(name) VALUES('Main') RETURNING id");
      if(team===a)warehouse=wh.id;
      await rows("INSERT INTO products(sku,name,category) VALUES('SAME','Item','Test')");
      assert.equal((await first('SELECT inventory_dashboard() AS kpi')).kpi.total_products,1);
    }
    await rows("SELECT set_config('request.headers',$1,false)",[JSON.stringify({'x-stocksense-team':a})]);
    const productA = (await first('SELECT id FROM products WHERE team_id=$1',[a])).id;
    const document = (await first("SELECT create_inventory_document('receipt',$1,'Supplier',$2,$3) AS d",
      [warehouse,JSON.stringify([{product_id:productA,quantity:3}]),{userId:a}])).d;
    await rows("UPDATE receipts SET status='ready' WHERE id=$1",[document.id]);
    const delivery = (await first("SELECT create_inventory_document('delivery',$1,'Customer',$2,$3) AS d",
      [warehouse,JSON.stringify([{product_id:productA,quantity:40}]),{userId:a}])).d;
    await rows("UPDATE deliveries SET status='ready' WHERE id=$1",[delivery.id]);
    await assert.rejects(rows("SELECT validate_inventory_document('delivery',$1,$2)",[delivery.id,{userId:a}]), err => {
      assert.deepEqual(JSON.parse(err.detail),{productId:productA,sku:'SAME',requested:40,available:0});
      return true;
    });
    const adjustment = await first('INSERT INTO adjustments(product_id,warehouse_id,recorded_qty,physical_qty) VALUES ($1,$2,0,1) RETURNING id',[productA,warehouse]);
    await rows("SELECT set_config('request.headers',$1,false)",[JSON.stringify({'x-stocksense-team':b})]);
    await assert.rejects(rows("SELECT validate_inventory_document('receipt',$1,$2)",[document.id,{userId:b}]),/not found/i);
    await assert.rejects(rows("SELECT approve_stock_count($1,$2)",[adjustment.id,{userId:b}]),/not found/i);
    const foreignProduct = await first('SELECT id FROM products WHERE team_id=$1',[b]);
    await assert.rejects(rows('INSERT INTO stock_levels(product_id,warehouse_id,quantity) VALUES($1,$2,1)',[foreignProduct.id,warehouse]));
    for(const [user,expected] of [[a,a],[c,a],[b,b],[d,null]]) {
      await as(user);
      assert.deepEqual((await rows('SELECT team_id FROM products')).map(x=>x.team_id),expected?[expected]:[]);
      await assert.rejects(rows("UPDATE user_profiles SET membership='active' WHERE id=$1",[user]));
    }
    const manage = (target, key, action) => rows('SELECT manage_staff($1,$2,$3)',[target,key,action]);
    await as(c); await assert.rejects(manage(c,cc,'hold'), /manager access/);
    await as(b); await assert.rejects(manage(c,cc,'remove'), /membership changed/);
    await as(a); await assert.rejects(manage(a,ac,'hold'), /membership changed/);
    await assert.rejects(manage(c,'invalid','remove'), /membership changed/);
    await manage(c,cc,'hold');
    await as(c); assert.equal((await rows('SELECT id FROM products')).length,0);
    await rows("SELECT begin_membership('manager')");
    assert.equal((await first('SELECT membership FROM user_profiles WHERE id=$1',[c])).membership,'held');
    await as(d); await assert.rejects(rows("SELECT begin_membership('staff',$1,$2)",[a,cc]),/current code/);
    await as(a); await manage(c,cc,'resume');
    await as(c); assert.equal((await first('SELECT active_team() AS t')).t,a); assert.equal(await code(c),cc);
    await as(a); await manage(c,cc,'remove');
    await as(c); assert.equal((await first('SELECT active_team() AS t')).t,null); assert.equal(await code(c),null);
    await rows("SELECT begin_membership('staff',$1,$2)",[a,ac]);
    assert.equal((await first('SELECT membership FROM user_profiles WHERE id=$1',[c])).membership,'pending');
  } finally { await db.close(); }
});
