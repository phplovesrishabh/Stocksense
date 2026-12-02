const test = require('node:test');
const assert = require('node:assert/strict');
process.env.SUPABASE_URL = 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture';
const { teams } = require('../config/teamContext');
const { teamDb } = require('../config/supabase');

test('concurrent API requests keep their own workspace filters, database headers and write values', async t => {
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    calls.push({ url:new URL(url), team:options.headers.get('x-stocksense-team'), body:options.body && JSON.parse(options.body) });
    return new Response('[]',{headers:{'Content-Type':'application/json'}});
  });
  assert.throws(() => teamDb.from('products'),/active team/);
  await Promise.all(['team-a','team-b'].map(team => teams.run(team,async () => {
    await teamDb.from('products').select('id');
    await teamDb.from('warehouses').insert([{name:team}]);
    await teamDb.rpc('inventory_dashboard',{});
  })));
  for(const team of ['team-a','team-b']) {
    const group=calls.filter(c=>c.team===team);
    assert.equal(group.length,3);
    assert.equal(group[0].url.searchParams.get('team_id'),'eq.'+team);
    assert.equal(group[1].body[0].team_id,team);
    assert.ok(group[2].url.pathname.endsWith('/rpc/inventory_dashboard'));
  }
});
