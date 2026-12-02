const xmlrpc = require('xmlrpc');

function originFor(host, port) {
  if (!host) throw new Error('Configure the Odoo host on the API server.');
  const url = new URL(host.includes('://') ? host : 'https://' + host);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid Odoo origin.');
  }
  if (port) {
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Enter a valid port.');
    url.port = port;
  }
  return url.origin;
}

function connection(host, port, db, username, password) {
  const origin = originFor(host, port);
  const url = new URL(origin);
  const hosted = url.protocol === 'https:' && !url.port && /^[a-z0-9-]+\.odoo\.com$/.test(url.hostname);
  const configured = process.env.ODOO_HOST && originFor(process.env.ODOO_HOST, process.env.ODOO_PORT);
  if (!hosted && configured !== origin) {
    throw new Error('For self-hosted Odoo, set ODOO_HOST and ODOO_PORT on the StockSense server to match this address.');
  }
  if (!db || !username || !password) throw new Error('Enter the Odoo database and credentials.');
  async function call(path, method, args) {
    const options = { url: origin + '/xmlrpc/2/' + path, signal: AbortSignal.timeout(15000) };
    const client = origin.startsWith('https:') ? xmlrpc.createSecureClient(options) : xmlrpc.createClient(options);
    return new Promise((resolve, reject) => client.methodCall(method, args, (err, value) =>
      err ? reject(new Error('Odoo request failed. Check connectivity, credentials and permissions.')) : resolve(value)));
  }
  return {
    async authenticate() {
      const uid = await call('common', 'authenticate', [db, username, password, {}]);
      if (!Number.isInteger(uid) || uid <= 0) throw new Error('Odoo authentication failed.');
      return uid;
    },
    page(uid, after) {
      return call('object', 'execute_kw', [db, uid, password, 'product.product', 'search_read',
        [[['id', '>', after], ['default_code', '!=', false]]],
        { fields: ['id', 'default_code', 'name', 'categ_id', 'uom_id'], order: 'id asc', limit: 200 }]);
    }
  };
}

async function testConnection(...args) {
  const uid = await connection(...args).authenticate();
  return { success: true, uid };
}

async function syncProducts(supabase, ...args) {
  const remote = connection(...args);
  const uid = await remote.authenticate();
  const products = [];
  let after = 0;
  while (true) {
    const rows = await remote.page(uid, after);
    if (!Array.isArray(rows)) throw new Error('Invalid catalog response from Odoo.');
    if (!rows.length) break;
    for (const row of rows) {
      if (!Number.isInteger(row.id) || row.id <= after || !row.default_code || !row.name) throw new Error('Invalid product in Odoo catalog.');
      after = row.id;
      products.push({ sku: row.default_code, name: row.name, category: row.categ_id?.[1] || 'Uncategorized',
        unit_of_measure: row.uom_id?.[1] || 'units' });
    }
  }
  if (products.length) {
    const { error } = await supabase.from('products').upsert(products, { onConflict: 'sku', defaultToNull: false });
    if (error) throw new Error('Catalog import failed: ' + error.message);
  }
  return { success: true, synced_count: products.length, errors: [] };
}

module.exports = { testConnection, syncProducts };
