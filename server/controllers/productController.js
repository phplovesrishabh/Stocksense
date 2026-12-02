const { teamDb } = require('../config/supabase');
const { actorFor, inventoryRpc } = require('../services/inventoryService');
const { z } = require('zod');

const fields = z.object({
  sku: z.string().trim().min(1),
  name: z.string().trim().min(1),
  category: z.string().trim().min(1),
  unit_of_measure: z.string().trim().min(1),
  reorder_threshold: z.number().int().nonnegative()
});
const projection = '*,stock_levels(quantity,warehouse_id,warehouses(name,location))';

exports.getProducts = async (req, res) => {
  const products = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    let query = teamDb.from('products').select(projection).order('created_at', { ascending: false }).order('id');
    if (req.query.q) {
      const pattern = JSON.stringify('%' + String(req.query.q).replace(/[\\%_]/g, '\\$&') + '%');
      query = query.or('name.ilike.' + pattern + ',sku.ilike.' + pattern);
    }
    const { data, error } = await query.range(offset, offset + size - 1);
    if (error) throw error;
    products.push(...data);
    if (data.length < size) break;
  }
  res.json({ success: true, count: products.length, data: products });
};

exports.getProduct = async (req, res) => {
  const { data, error } = await teamDb.from('products').select(projection).eq('id', req.params.id).maybeSingle();
  if (error) throw error;
  if (!data) return res.status(404).json({ success: false, error: 'Product not found' });
  res.json({ success: true, data });
};

exports.saveProduct = async (req, res) => {
  const body = req.body;
  const parsed = fields.safeParse({ ...body, unit_of_measure: body.unit_of_measure ?? body.uom ?? 'units',
    reorder_threshold: body.reorder_threshold ?? body.min_threshold ?? 0 });
  if (!parsed.success) return res.status(400).json({ success: false, error: 'Check product fields and reorder threshold.' });
  if (req.params.id) {
    const { data, error } = await teamDb.from('products').update(parsed.data).eq('id', req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Product not found' });
    return res.json({ success: true, data });
  }
  const opening = body.initial_stock ?? 0;
  if (!Number.isSafeInteger(opening) || opening < 0 || (opening > 0 && !body.warehouse_id)) {
    return res.status(400).json({ success: false, error: 'Opening stock requires a nonnegative integer and a warehouse for positive stock.' });
  }
  const data = await inventoryRpc('create_inventory_product', {
    fields: parsed.data, opening, warehouse: body.warehouse_id || null, actor: actorFor(req.user)
  });
  res.status(201).json({ success: true, data });
};
