const { teamDb: supabase } = require('../config/supabase');
const { inventoryRpc, actorFor } = require('../services/inventoryService');

// @desc    Get all adjustments
// @route   GET /api/v1/adjustments
// @access  Private
exports.getAdjustments = async (req, res, next) => {
  try {
    const { status, warehouse_id } = req.query;
    let query = supabase.from('adjustments').select(`
      *,
      warehouse:warehouses(name),
      product:products(name, sku, unit_of_measure),
      submitted_by_user:user_profiles!adjustments_submitted_by_fkey(full_name),
      reviewed_by_user:user_profiles!adjustments_reviewed_by_fkey(full_name)
    `).order('submitted_at', { ascending: false });

    if (req.user.role !== 'manager') query = query.eq('submitted_by', req.user.id);
    if (status) query = query.eq('status', status);
    if (warehouse_id) query = query.eq('warehouse_id', warehouse_id);

    const { data, error } = await query;
    if (error) throw error;
    res.status(200).json({ success: true, count: data?.length || 0, data: data || [] });
  } catch (error) {
    next(error);
  }
};

// @desc    Get a single adjustment
// @route   GET /api/v1/adjustments/:id
// @access  Private
exports.getAdjustment = async (req, res, next) => {
  try {
    let query = supabase.from('adjustments').select(`
      *,
      warehouse:warehouses(name),
      product:products(name, sku, unit_of_measure),
      submitted_by_user:user_profiles!adjustments_submitted_by_fkey(full_name),
      reviewed_by_user:user_profiles!adjustments_reviewed_by_fkey(full_name)
    `).eq('id', req.params.id);
    if (req.user.role !== 'manager') query = query.eq('submitted_by', req.user.id);
    const { data, error } = await query.maybeSingle();
    if (!error && !data) return res.status(404).json({ success: false, error: 'Adjustment not found' });

    if (error) throw error;
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Submit a manual stock adjustment for approval
// @route   POST /api/v1/adjustments
// @access  Private
exports.createAdjustment = async (req, res, next) => {
  try {
    const { warehouse_id, product_id, physical_qty, reason } = req.body;

    if (!warehouse_id || !product_id || physical_qty === undefined) {
      return res.status(400).json({ success: false, error: 'Warehouse ID, Product ID, and Physical Quantity are required.' });
    }

    // 1. Get current stock
    const { data: currentStock, error: stockError } = await supabase
      .from('stock_levels')
      .select('quantity')
      .eq('product_id', product_id)
      .eq('warehouse_id', warehouse_id)
      .maybeSingle();
    if (stockError) throw stockError;

    const recorded_qty = currentStock ? currentStock.quantity : 0;

    if (req.body.recorded_qty !== undefined && req.body.recorded_qty !== recorded_qty) {
      return res.status(409).json({ success: false, error: 'Stock changed since the count. Refresh and recount.' });
    }

    // 2. Insert pending adjustment record
    const { data: adjustment, error: adjustmentError } = await supabase
      .from('adjustments')
      .insert([{ 
        warehouse_id, 
        product_id, 
        recorded_qty, 
        physical_qty, 
        reason,
        status: 'pending_approval',
        submitted_by: req.user.id 
      }])
      .select()
      .single();

    if (adjustmentError) throw adjustmentError;

    res.status(201).json({ success: true, data: adjustment });
  } catch (error) {
    next(error);
  }
};

// @desc    Approve an adjustment
// @route   POST /api/v1/adjustments/:id/approve
// @access  Private (Manager only)
exports.approveAdjustment = async (req, res, next) => {
  try {
    const data = await inventoryRpc('approve_stock_count', { doc_id: req.params.id, actor: actorFor(req.user) });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Reject an adjustment
// @route   POST /api/v1/adjustments/:id/reject
// @access  Private (Manager only)
exports.rejectAdjustment = async (req, res, next) => {
  try {
    const { data: adj, error: fetchErr } = await supabase
      .from('adjustments')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (fetchErr || !adj) return res.status(404).json({ success: false, error: 'Adjustment not found' });
    if (adj.status !== 'pending_approval') return res.status(400).json({ success: false, error: 'Adjustment is not pending' });

    const { data: updatedAdj, error: updErr } = await supabase
      .from('adjustments')
      .update({ status: 'rejected', reviewed_by: req.user.id, reviewed_at: new Date() })
      .eq('id', adj.id)
      .eq('status', 'pending_approval')
      .select()
      .single();

    if (updErr) throw updErr;

    res.status(200).json({ success: true, data: updatedAdj });
  } catch (error) {
    next(error);
  }
};
