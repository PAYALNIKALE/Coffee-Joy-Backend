const express = require('express');
const { addShippingAddress, deleteShippingAddress, getShippingAddresses, updateShippingAddress } = require('../controllers/shippingAddress.controller.js');
const { authMiddleware } = require('../middleware/userAuth.middleware.js');

const shippingRouter = express.Router();

shippingRouter.post('/add', authMiddleware, addShippingAddress);
shippingRouter.get('/', authMiddleware, getShippingAddresses);
shippingRouter.put('/:id', authMiddleware, updateShippingAddress);
shippingRouter.delete('/:id', authMiddleware, deleteShippingAddress);

module.exports = shippingRouter;


