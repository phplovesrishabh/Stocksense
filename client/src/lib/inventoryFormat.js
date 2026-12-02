const dateOptions = { day: '2-digit', month: 'short', year: 'numeric' };
const dayFormat = new Intl.DateTimeFormat('en-GB', dateOptions);
const timeFormat = new Intl.DateTimeFormat('en-GB', { ...dateOptions, hour: '2-digit', minute: '2-digit' });
export const dateLabel = value => dayFormat.format(new Date(value));
export const timeLabel = value => timeFormat.format(new Date(value));
export const refLabel = id => id?.slice(0, 8).toUpperCase() || '—';

export function unitLabel(unit, qty = 1) {
  const key = (unit || '').toLowerCase();
  if (['meter','meters','metre','metres','m'].includes(key)) return 'm';
  if (['liter','liters','litre','litres','l'].includes(key)) return 'L';
  if (['piece','pieces','pc','pcs'].includes(key)) return 'pcs';
  for (const [one, many] of [['box','boxes'],['pack','packs'],['unit','units'],['pallet','pallets'],['dozen','dozens']]) {
    if (key === one || key === many) return Math.abs(qty) === 1 ? one : many;
  }
  return unit || '';
}
export function quantity(qty, unit, signed = false) {
  if (qty == null) return '—';
  return [(signed && qty > 0 ? '+' : '') + qty, unitLabel(unit, qty)].filter(Boolean).join(' ');
}
export function documentRef(d) {
  for (const [key, path] of [['receiptId','receipts'],['deliveryId','deliveries'],['adjustmentId','adjustments']]) {
    if (d[key]) return { label: refLabel(d[key]), path: '/' + path + '/' + d[key] };
  }
  return null;
}
export function activityText(log) {
  const m = log.movement || {};
  const d = log.details || {};
  if (log.actionType === 'WAREHOUSE_CREATED') return 'Created warehouse ' + (d.name || m.warehouse || refLabel(d.warehouseId));
  if (log.actionType === 'ODOO_SYNC') return 'Synced ' + (d.syncedCount ?? 0) + ' products';
  return [m.name || d.name, m.sku || d.sku, m.quantity != null && quantity(m.quantity, m.unit, true), m.party || d.supplierName || d.customerRef].filter(Boolean).join(' · ') || log.actionType;
}
