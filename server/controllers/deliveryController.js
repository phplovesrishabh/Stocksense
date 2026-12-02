const { teamDb: supabase } = require('../config/supabase');
const { inventoryRpc, actorFor } = require('../services/inventoryService');

// @desc    Get all deliveries
// @route   GET /api/v1/deliveries
// @access  Private
exports.getDeliveries = async (req, res, next) => {
  try {
    const { status, warehouse_id } = req.query;
    
    let query = supabase.from('deliveries').select(`
      *,
      warehouse:warehouses(name),
      created_by_user:user_profiles!deliveries_created_by_fkey(full_name),
      delivery_items(count)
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

// @desc    Get single delivery
// @route   GET /api/v1/deliveries/:id
// @access  Private
exports.getDeliveryById = async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('deliveries')
      .select(`
        *,
        warehouse:warehouses(name),
        created_by_user:user_profiles!deliveries_created_by_fkey(full_name),
        delivery_items(
          *,
          product:products(name, sku, unit_of_measure)
        )
      `)
      .eq('id', req.params.id)
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Delivery not found' });

    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a delivery
// @route   POST /api/v1/deliveries
// @access  Private
exports.createDelivery = async (req, res, next) => {
  try {
    const { warehouse_id, customer_ref, items } = req.body;

    if (!warehouse_id || !customer_ref || !items || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Warehouse ID, Customer Ref, and items are required.' });
    }

    const delivery = await inventoryRpc('create_inventory_document', {
      kind: 'delivery', warehouse: warehouse_id, reference: customer_ref, lines: items, actor: actorFor(req.user)
    });
    res.status(201).json({ success: true, data: delivery });
  } catch (error) {
    next(error);
  }
};

// @desc    Update delivery status
// @route   PUT /api/v1/deliveries/:id/status
// @access  Private
exports.updateDeliveryStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['draft', 'waiting', 'ready', 'cancelled'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: 'Invalid status update.' });
    }

    const { data, error } = await supabase
      .from('deliveries')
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

// @desc    Validate a delivery (process stock)
// @route   POST /api/v1/deliveries/:id/validate
// @access  Private
exports.validateDelivery = async (req, res, next) => {
  try {
    const data = await inventoryRpc('validate_inventory_document', {
      kind: 'delivery', doc_id: req.params.id, actor: actorFor(req.user)
    });
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
