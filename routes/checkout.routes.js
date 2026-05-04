const express = require("express");
const router = express.Router();

const { createCheckoutSession ,getCheckoutPreview} = require("../controllers/checkout.controller.js");
const {authMiddleware} = require("../middleware/userAuth.middleware.js");

/* =========================
   CHECKOUT PREVIEW
========================= */
router.post("/preview", authMiddleware, createCheckoutSession);
router.get(
  "/preview/:session_id",
  authMiddleware,
  getCheckoutPreview
);


module.exports = router;
