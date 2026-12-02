const { teamDb: supabase } = require('../config/supabase');
const { inventoryRpc, actorFor } = require('../services/inventoryService');

// @desc    Get all receipts
// @route   GET /api/v1/receipts
// @access  Private
exports.getReceipts = async (req, res, next) => {
  try {
    const { status, warehouse_id } = req.query;
    
    let query = supabase.from('receipts').select(`
      *,
      warehouse:warehouses(name),
      created_by_user:user_profiles!receipts_created_by_fkey(full_name),
      receipt_items(count)
    `).order('created_at', { ascending: false });

    if (status === 'pending') query = query.in('status', ['draft','waiting','ready']);
    else if (status) query = query.eq('status', status);
    if (warehouse_id) query = query.eq('warehouse_id', warehouse_id);

    const { data, error } = await query;
    if (error) throw error;

    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single receipt
// @route   GET /api/v1/receipts/:id
// @access  Private
exports.getReceiptById = async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('receipts')
      .select(`
        *,
        warehouse:warehouses(name),
        created_by_user:user_profiles!receipts_created_by_fkey(full_name),
        receipt_items(
          *,
          product:products(name, sku, unit_of_measure)
        )
      `)
      .eq('id', req.params.id)
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Receipt not found' });

    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a receipt
// @route   POST /api/v1/receipts
// @access  Private
exports.createReceipt = async (req, res, next) => {
  try {
    const { warehouse_id, supplier_name, items } = req.body;

    if (!warehouse_id || !supplier_name || !items || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Warehouse ID, Supplier, and items are required.' });
    }

    const receipt = await inventoryRpc('create_inventory_document', {
      kind: 'receipt', warehouse: warehouse_id, reference: supplier_name, lines: items, actor: actorFor(req.user)
    });
    res.status(201).json({ success: true, data: receipt });
  } catch (error) {
    next(error);
  }
};

// @desc    Update receipt status
// @route   PUT /api/v1/receipts/:id/status
// @access  Private
exports.updateReceiptStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['draft', 'waiting', 'ready', 'cancelled'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status update.' });
    }

    const { data, error } = await supabase
      .from('receipts')
      .update({ status })
      .eq('id', req.params.id)
      .in('status', { draft: ['draft', 'waiting', 'ready'], waiting: ['draft', 'waiting'], ready: ['waiting', 'ready'], cancelled: ['draft', 'waiting', 'ready', 'cancelled'] }[status])
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(409).json({ success: false, error: 'Document status has changed. Refresh and try again.' });
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Validate a receipt (process stock)
// @route   POST /api/v1/receipts/:id/validate
// @access  Private
exports.validateReceipt = async (req, res, next) => {
  try {
    const data = await inventoryRpc('validate_inventory_document', {
      kind: 'receipt', doc_id: req.params.id, actor: actorFor(req.user)
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
