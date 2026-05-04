const express = require('express');
const {authMiddleware} = require('../middleware/userAuth.middleware.js');
const {sellerAuthMiddleware} = require('../middleware/sellerAuth.middleware.js');
const { createCoupon, applyCoupon, getCoupons, getCouponById, updateCoupon, deleteCoupon } = require('../controllers/coupon.controller.js');

const router = express.Router();

router.post("/create", sellerAuthMiddleware, createCoupon);   // Admin
router.post("/apply", authMiddleware, applyCoupon);          // User
router.get("/allcoupons",sellerAuthMiddleware, getCoupons);
router.get("/couponByID/:id",sellerAuthMiddleware, getCouponById);
router.patch("/update/:id", sellerAuthMiddleware, updateCoupon);
router.delete("/delete/:id",sellerAuthMiddleware, deleteCoupon);


module.exports = router;
