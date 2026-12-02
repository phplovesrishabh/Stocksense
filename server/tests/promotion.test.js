const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
process.env.SUPABASE_URL = 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'local-test';
const { supabaseAdmin } = require('../config/supabase');
const auth = require('../routes/auth');

test('manager promotes only an active staff member of their workspace', async t => {
  const people = [
    { id:'owner', team_id:'alpha', role:'manager', membership:'active' },
    { id:'staff', team_id:'alpha', role:'staff', membership:'active' },
    { id:'other', team_id:'beta', role:'staff', membership:'active' },
    { id:'pending', team_id:'alpha', role:'staff', membership:'pending' }
  ];
  t.mock.method(supabaseAdmin.auth,'getUser', async id => ({ data:{user:{id}} }));
  t.mock.method(supabaseAdmin,'from', () => {
    let rows=people.slice();
    let update;
    return {
      select(){return this;}, order(){return this;}, range(a,b){rows=rows.slice(a,b+1);return this;},
      eq(key,value){rows=rows.filter(row=>row[key]===value);return this;},
      update(values){update=values;return this;},
      single(){return {data:rows[0]};},
      maybeSingle(){if(update) rows.forEach(row=>Object.assign(row,update));return this.single();},
      then(resolve){resolve({data:rows});}
    };
  });
  const app=express();app.use(express.json());app.use(auth);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const patch=(actor,target,role='manager')=>fetch(base+'/users/'+target+'/role',{method:'PATCH',headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},body:JSON.stringify({role})});
  const list=await fetch(base+'/users?page=0',{headers:{Authorization:'Bearer owner'}});
  assert.deepEqual((await list.json()).data.map(row=>row.id),['owner','staff']);
  assert.equal((await patch('staff','staff')).status,403);
  assert.equal((await patch('owner','other')).status,404);
  assert.equal((await patch('owner','pending')).status,404);
  assert.equal((await patch('owner','staff')).status,200);
  assert.equal((await patch('owner','staff')).status,200);
  assert.equal(people[1].role,'manager');
  assert.equal(people[1].team_id,'alpha');
  assert.equal((await patch('staff','owner','staff')).status,403);
});
