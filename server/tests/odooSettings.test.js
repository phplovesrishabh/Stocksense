const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const settings = require('../services/odooSettings');

test('saved credentials round-trip for the scheduler and stay bound to the original connection', async t => require('../config/teamContext').teams.run('testing-team', async () => {
  process.env.ODOO_ENCRYPTION_KEY = 'isolated-test-key';
  const model = mongoose.model('OdooSettings');
  let row;
  t.mock.method(model, 'updateOne', async (_filter, update) => { row = update.$set; });
  t.mock.method(model, 'findById', () => ({ lean: async () => row }));
  const fields = { host: 'https://example.odoo.com', port: '', db: 'inventory', username: 'sync-user' };
  const config = { ...fields, password: 'test-credential' };
  await settings.save(config);
  assert.ok(!JSON.stringify(row).includes(config.password));
  assert.deepEqual(await settings.describe(), { ...fields, hasSecret: true });
  assert.deepEqual(await settings.resolve(), config);
  assert.deepEqual(await settings.resolve({ ...fields, password: '' }), config);
  assert.ok(!(await settings.resolve({ ...fields, host: 'https://another.odoo.com' })).password);
}));
