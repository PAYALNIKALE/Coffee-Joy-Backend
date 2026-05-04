const express = require('express');
const { addToCart, getCart, removeFromCart, updateCartItem,addSubscriptionToCart } = require('../controllers/cart.controller.js');
const { authMiddleware } = require('../middleware/userAuth.middleware.js');

const cartRouter = express.Router();

cartRouter.get('/getcart', authMiddleware, getCart);
cartRouter.post('/addcart', authMiddleware, addToCart);
cartRouter.put('/updatecartitem/:itemId', authMiddleware, updateCartItem);
cartRouter.delete('/removefromcart/:itemId', authMiddleware, removeFromCart);
cartRouter.post('/addsubscriptiontocart', authMiddleware, addSubscriptionToCart);

module.exports = cartRouter;



