const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { once } = require('node:events');
process.env.SUPABASE_URL = 'http://127.0.0.1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'local-test-key';
const { supabaseAdmin } = require('../config/supabase');
const adjustments = require('../routes/adjustments');

test('adjustment API scopes staff reads and reserves review for managers', async t => {
  const records = [{ id: 'a', team_id: 'team', submitted_by: 'one' }, { id: 'b', team_id: 'team', submitted_by: 'two' }];
  t.mock.method(supabaseAdmin.auth, 'getUser', async token => ({
    data: { user: ['one','two'].includes(token) ? { id: token, email: token + '@test.invalid' } : null }
  }));
  t.mock.method(supabaseAdmin, 'from', table => {
    let rows = table === 'user_profiles' ? [{ id: 'one', membership:'active', team_id:'team', role: 'staff' }, { id: 'two', membership:'active', team_id:'team', role: 'manager' }] : records;
    return {
      select() { return this; }, order() { return this; },
      eq(column, value) { rows = rows.filter(row => row[column] === value); return this; },
      single() { return { data: rows[0] }; }, maybeSingle() { return { data: rows[0] }; },
      then(resolve) { resolve({ data: rows }); }
    };
  });
  const app = express();
  app.use('/adjustments', adjustments);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/adjustments';
  const get = (token, path = '', method = 'GET') => fetch(url + path, { method, headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await get('invalid')).status, 401);
  assert.deepEqual((await (await get('one')).json()).data, [records[0]]);
  assert.equal((await get('one','/b')).status, 404);
  assert.equal((await get('one','/a/approve','POST')).status, 403);
  assert.deepEqual((await (await get('two')).json()).data, records);
});
