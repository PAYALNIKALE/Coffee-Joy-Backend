const express = require('express');
const {
  // createOrder,
  getMyOrders,
  getOrderById,
  getAllOrders
} = require('../controllers/order.controller.js');
const { authMiddleware } = require('../middleware/userAuth.middleware.js');
const { sellerAuthMiddleware } = require('../middleware/sellerAuth.middleware.js');


const router = express.Router();

// router.post('/add-order', authMiddleware, createOrder);
router.get('/my-order', authMiddleware, getMyOrders);
router.get('/get-all-orders', sellerAuthMiddleware, getAllOrders);
router.get('/:id', authMiddleware, getOrderById);

module.exports = router;