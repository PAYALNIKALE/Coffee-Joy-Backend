const express = require("express");
const {
  createPayment,
  verifyPayment,getAllPayments, refundPayment, verifySubscriptionPayment
} = require("../controllers/payment.controller");
const { authMiddleware } = require('../middleware/userAuth.middleware.js');
const {sellerAuthMiddleware} = require("../middleware/sellerAuth.middleware.js");

const router = express.Router();

router.post("/create", authMiddleware, createPayment);
router.get("/verify", verifyPayment);
router.get("/verify-subscription", verifySubscriptionPayment);
router.get("/all", sellerAuthMiddleware, getAllPayments);
router.post("/refund", sellerAuthMiddleware, refundPayment);


module.exports = router;
