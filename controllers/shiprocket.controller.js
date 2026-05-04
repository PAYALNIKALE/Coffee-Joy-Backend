const db = require("../config/db.js");
const shiprocket = require("../config/shiprocket.js");
const getShiprocketToken = require("../helpers/shiprocketToken.js");

/* ================= BOX LOGIC ================= */
const getBoxByWeight = (weight) => {
  if (weight <= 0.5) return { length: 20, breadth: 15, height: 10 };
  if (weight <= 2) return { length: 30, breadth: 20, height: 10 };
  return { length: 40, breadth: 30, height: 20 };
};

/* ================= CREATE SHIPMENT ================= */
exports.createShipment = async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!orderId) {
      return res.status(400).json({ message: "orderId is required" });
    }

    /* Prevent duplicate shipment */
    const [[existing]] = await db.execute(
      "SELECT * FROM shiprocket_shipments WHERE order_id=?",
      [orderId]
    );
    if (existing) {
      return res.status(409).json({
        message: "Shipment already exists",
        shipment_id: existing.shipment_id,
        awb_code: existing.awb_code,
        status: existing.status
      });
    }

    /* Order */
    const [[order]] = await db.execute(
      "SELECT * FROM orders WHERE id=?",
      [orderId]
    );
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    /* Address */
    const [[address]] = await db.execute(
      "SELECT * FROM order_addresses WHERE order_id=?",
      [orderId]
    );
    if (!address) {
      return res.status(400).json({ message: "Order address missing" });
    }

    /* Items */
    const [items] = await db.execute(
      "SELECT * FROM order_items WHERE order_id=?",
      [orderId]
    );
    if (!items.length) {
      return res.status(400).json({ message: "Order items missing" });
    }

    /* Products */
    const productIds = items.map(i => i.product_id);
    const placeholders = productIds.map(() => "?").join(",");
    const [products] = await db.execute(
      `SELECT id, name, sku, weight FROM products WHERE id IN (${placeholders})`,
      productIds
    );

    /* Weight calculation */
    let totalWeight = 0;
    items.forEach(i => {
      const p = products.find(pr => pr.id === i.product_id);
      const w = Number(p?.weight || 0.5);
      totalWeight += w * Number(i.quantity);
    });
    if (totalWeight <= 0) totalWeight = 0.5;

    const box = getBoxByWeight(totalWeight);
    const isCOD = order.payment_method?.toUpperCase() === "COD";

    const token = await getShiprocketToken();

    /* Shiprocket payload */
    const payload = {
      order_id: `ORDER_${order.id}_${Date.now()}`,
      order_date: new Date().toISOString().slice(0, 10),
      pickup_location: process.env.SHIPROCKET_PICKUP || "Primary",

      billing_customer_name: address.full_name,
      billing_last_name: address.full_name,
      billing_address: address.address_line1,
      billing_city: address.city,
      billing_pincode: Number(address.postal_code),
      billing_state: address.state,
      billing_country: address.country || "India",
      billing_phone: address.phone,
      billing_email: order.email || "no-reply@test.com",

      shipping_is_billing: true,

      order_items: items.map(i => {
        const p = products.find(pr => pr.id === i.product_id);
        return {
          name: p?.name || "Product",
          sku: p?.sku || String(i.product_id),
          units: Number(i.quantity),
          selling_price: Number(i.price)
        };
      }),

      payment_method: isCOD ? "COD" : "Prepaid",
      sub_total: Number(order.final_amount || order.total_amount),

      length: box.length,
      breadth: box.breadth,
      height: box.height,
      weight: Number(totalWeight.toFixed(2))
    };

    /* Create shipment */
    const response = await shiprocket.post(
      "/orders/create/adhoc",
      payload,
      { headers: { Authorization: `Bearer ${token}` } }
    );

    const sr = response.data;

    /* INSERT — shipment_id REQUIRED by schema */
    await db.execute(
      `INSERT INTO shiprocket_shipments
       (order_id, shiprocket_order_id, shipment_id, status)
       VALUES (?, ?, ?, ?)`,
      [
        order.id,
        sr.order_id,
        sr.shipment_id,
        "CREATED"
      ]
    );

    return res.json({
      message: "Shipment created successfully",
      shipment_id: sr.shipment_id,
      shiprocket_order_id: sr.order_id,
      status: "CREATED"
    });

  } catch (err) {
    console.error("CREATE SHIPMENT ❌", err.response?.data || err.message);
    return res.status(500).json({
      message: "Failed to create shipment",
      error: err.response?.data || err.message
    });
  }
};

/* ================= GENERATE AWB ================= */
exports.generateAWB = async (req, res) => {
  try {
    const { shipment_id, courier_company_id } = req.body;
    if (!shipment_id || !courier_company_id) {
      return res.status(400).json({
        message: "shipment_id & courier_company_id required"
      });
    }

    const token = await getShiprocketToken();

    /* Assign AWB */
    const response = await shiprocket.post(
      "/couriers/awb/generate",
      {
        shipment_id: Number(shipment_id),
        courier_company_id
      },
      { headers: { Authorization: `Bearer ${token}` } }
    );

    const data = response.data || {};
    const awbCode = data.awb_code || null;
    const courierName = data.courier_name || null;

    /* Update DB — ENUM SAFE */
    await db.execute(
      `UPDATE shiprocket_shipments
       SET awb_code=?, courier_name=?, courier_company_id=?, status=?
       WHERE shipment_id=?`,
      [
        awbCode,
        courierName,
        courier_company_id,
        awbCode ? "AWB_ASSIGNED" : "CREATED",
        shipment_id
      ]
    );

    return res.json({
      message: awbCode
        ? "AWB generated successfully"
        : "AWB generation initiated",
      shipment_id,
      awb_code: awbCode,
      courier_name: courierName,
      status: awbCode ? "AWB_ASSIGNED" : "CREATED"
    });

  } catch (err) {
    console.error("GENERATE AWB ❌", err.response?.data || err.message);
    return res.status(500).json({
      message: "AWB generation failed",
      error: err.response?.data || err.message
    });
  }
};
