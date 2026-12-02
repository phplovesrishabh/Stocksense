const express = require('express');
const { getProducts, getProduct, saveProduct } = require('../controllers/productController');
const { authenticate } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');

const router = express.Router();

// Apply auth middleware to all routes in this file
router.use(authenticate);

router.route('/')
  .get(getProducts)
  // Only managers can create products
  .post(requireRole(['manager']), saveProduct);

router.get('/search', getProducts);
router.route('/:id').get(getProduct).put(requireRole(['manager']), saveProduct);

module.exports = router;
