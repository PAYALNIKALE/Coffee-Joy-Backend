const express = require("express");
const router = express.Router();

const {
  createInvoice,
  getInvoice,
  getInvoiceByOrder,
  generateInvoicePDF
} = require("../controllers/invoice.controller");

// CREATE INVOICE
router.post("/create/:orderId", createInvoice);

// GET INVOICE BY ID
router.get("/:invoiceId", getInvoice);

// GET INVOICE BY ORDER ID
router.get("/order/:orderId", getInvoiceByOrder);

// DOWNLOAD INVOICE PDF

router.get("/:id/pdf", generateInvoicePDF);

module.exports = router;