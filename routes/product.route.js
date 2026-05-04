const express = require('express');
const { upload } = require('../middleware/multer.js');
const {
  // Product CRUD
  addProduct,
  deleteProduct,
  getAllProducts,
  getProduct,
  updateProduct
} = require('../controllers/product.controller.js');
const { sellerAuthMiddleware } = require('../middleware/sellerAuth.middleware.js');

const productRouter = express.Router();

/**
 * ✅ PUBLIC ROUTES (Sabko access)
 */
productRouter.get('/all-products', getAllProducts);
productRouter.get('/get-product/:identifier', getProduct);

/**
 * ✅ SELLER PROTECTED ROUTES (Sirf seller login karke)
 */
productRouter.post(
  '/add-product',
  sellerAuthMiddleware,
  upload.array('images', 4),
  addProduct
);

productRouter.put(
  '/update-product/:identifier',
  sellerAuthMiddleware,
  upload.array('images', 4),
  updateProduct
);

productRouter.delete(
  '/delete-product/:identifier',
  sellerAuthMiddleware,
  deleteProduct
);

module.exports = productRouter;
