const test = require('node:test');
const assert = require('node:assert/strict');
const xmlrpc = require('xmlrpc');
const { once } = require('node:events');
const { syncProducts, testConnection } = require('../services/odooService');

test('catalog sync authenticates, reads XML-RPC pages and persists only catalog fields', async t => {
  const host = 'http://127.0.0.1';
  const server = xmlrpc.createServer({ host: '127.0.0.1', port: 0 });
  await once(server.httpServer, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.httpServer.address().port;
  process.env.ODOO_HOST = host;
  process.env.ODOO_PORT = String(port);
  server.on('authenticate', (_err, args, done) => done(null, args[2] === 'valid' ? 10 : false));
  let pages = 0;
  server.on('execute_kw', (_err, args, done) => {
    assert.equal(args[3], 'product.product');
    assert.equal(args[4], 'search_read');
    assert.equal(args[5][0][0][2], pages);
    done(null, pages++ === 0 ? [{ id: 1, default_code: 'A', name: 'Widget', categ_id: [1,'Widgets'], uom_id: [3,'pcs'] }] : []);
  });
  await assert.rejects(testConnection(host, port, 'db', 'user', 'invalid'), /authentication failed/);
  let written;
  const database = { from(table) {
    assert.equal(table, 'products');
    return { async upsert(rows, opts) { assert.equal(opts.onConflict, 'sku'); written = rows; return { error: null }; } };
  } };
  const result = await syncProducts(database, host, port, 'db', 'user', 'valid');
  assert.equal(result.synced_count, 1);
  assert.equal(pages, 2);
  assert.deepEqual(written, [{ sku: 'A', name: 'Widget', category: 'Widgets', unit_of_measure: 'pcs' }]);
});
