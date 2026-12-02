const { inventoryRpc } = require('../services/inventoryService');

exports.getDashboardMetrics = async (_req, res) => {
  const data = await inventoryRpc('inventory_dashboard', {});
  res.json({ success: true, data });
};
