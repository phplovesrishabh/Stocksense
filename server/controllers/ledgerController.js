const { teamId, legacyTeam } = require('../config/teamContext');
const AuditLog = require('../models/AuditLog');
const { teamDb } = require('../config/supabase');

async function lookup(table, ids, columns) {
  if (!ids.length) return new Map();
  const { data, error } = await teamDb.from(table).select(columns).in('id', ids);
  if (error) throw error;
  return new Map(data.map(row => [row.id, row]));
}

async function enrich(logs) {
  const ids = key => [...new Set(logs.map(log => log.details?.[key]).filter(Boolean))];
  const [products, warehouses, receipts, deliveries] = await Promise.all([
    lookup('products', ids('productId'), 'id,name,sku,unit_of_measure'),
    lookup('warehouses', ids('warehouseId'), 'id,name'),
    lookup('receipts', ids('receiptId'), 'id,supplier_name'),
    lookup('deliveries', ids('deliveryId'), 'id,customer_ref')
  ]);
  return logs.map(log => {
    const d = log.details || {};
    const p = products.get(d.productId);
    return { ...log, movement: {
      quantity: d.quantityDelta ?? d.delta ?? null, unit: p?.unit_of_measure,
      name: d.productName || p?.name, sku: d.productSku || p?.sku,
      party: d.supplierName || d.customerRef || receipts.get(d.receiptId)?.supplier_name || deliveries.get(d.deliveryId)?.customer_ref,
      warehouse: d.warehouseName || warehouses.get(d.warehouseId)?.name
    } };
  });
}

exports.getAuditLogs = async (req, res) => {
  const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 100));
  const product = req.query.product_id;
  const filter = product ? { 'details.productId': String(product) } : {};
  filter.teamId = teamId() === legacyTeam ? { $in: [null, legacyTeam] } : teamId();
  let query = teamDb.from('inventory_events').select('*').order('created_at', { ascending: false }).limit(limit);
  const paged = req.query.batch !== undefined;
  const offset = Math.max(0, parseInt(req.query.batch, 10) || 0) * limit;
  query = query.order('id', { ascending: false }).range(offset, offset + limit - 1);
  if (product) query = query.contains('details', { productId: String(product) });
  const [historical, { data, error }] = await Promise.all([AuditLog.find(filter).sort({ timestamp: -1, _id: -1 }).skip(offset).limit(limit).lean(), query]);
  if (error) throw error;
  const events = data.map(row => ({ _id: row.id, actionType: row.action, performedBy: row.actor, details: row.details, timestamp: row.created_at }));
  const logs = historical.concat(events).sort((a,b) => new Date(b.timestamp) - new Date(a.timestamp));
  res.json({ success: true, more: paged && (historical.length === limit || events.length === limit), data: await enrich(paged ? logs : logs.slice(0,limit)), count: paged ? logs.length : Math.min(limit, logs.length) });
};
