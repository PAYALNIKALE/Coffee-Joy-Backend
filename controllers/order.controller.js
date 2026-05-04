const db = require("../config/db.js");
const logger = require("../config/logger.js");

// ================= CREATE ORDER =================
const createOrder = async (req, res) => {
  const userId = req.user.id;
  const { checkout_session_id, payment_method } = req.body;

  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    // ✅ 1. DUPLICATE ORDER STOP
    const [existing] = await conn.execute(
      "SELECT id FROM orders WHERE checkout_session_id=?",
      [checkout_session_id],
    );

    if (existing.length) {
      return res.json({
        success: true,
        order_id: existing[0].id,
        message: "Order already created",
      });
    }

    // ✅ 2. GET SESSION
    const [sessions] = await conn.execute(
      "SELECT * FROM checkout_sessions WHERE id=? AND user_id=?",
      [checkout_session_id, userId],
    );

    if (!sessions.length) throw new Error("Session not found");

    const session = sessions[0];

    // ✅ 3. GET SESSION ITEMS
    const [items] = await conn.execute(
      "SELECT * FROM checkout_session_items WHERE session_id=?",
      [checkout_session_id],
    );

    if (!items.length) throw new Error("No items");

    // ✅ 4. CREATE ORDER (GST already included)
    const [order] = await conn.execute(
      `INSERT INTO orders 
      (user_id, checkout_session_id, total_amount, discount_amount, final_amount, status)
      VALUES (?,?,?,?,?,?)`,
      [
        userId,
        checkout_session_id,
        session.subtotal,
        session.discount,
        session.final_amount,
        payment_method === "COD" ? "PLACED" : "PENDING",
      ],
    );

    const orderId = order.insertId;

    // ✅ 5. INSERT ORDER ITEMS
    for (const i of items) {
      await conn.execute(
        `INSERT INTO order_items
(order_id, product_id, weight_kg, price, quantity, gst_percent, gst_amount)
VALUES (?,?,?,?,?,?,?)`,
        [
          orderId,
          i.product_id,
          i.weight_kg,
          i.price,
          i.quantity,
          i.gst_percent,
          i.gst_amount,
        ],
      );
    }

    // ✅ 6. PAYMENT ENTRY
    const paymentStatus = payment_method === "COD" ? "PENDING" : "SUCCESS";

    await conn.execute(
      `INSERT INTO payments 
(order_id, user_id, payment_method, status)
VALUES (?,?,?,?)`,
      [orderId, userId, payment_method, paymentStatus],
    );

    await conn.commit();

    return res.json({
      success: true,
      order_id: orderId,
    });
  } catch (err) {
    await conn.rollback();
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  } finally {
    conn.release();
  }
};
// ================= GET MY ORDERS =================
const getMyOrders = async (req, res) => {
  const userId = req.user.id;

  const [orders] = await db.execute(
    `SELECT
        o.id AS order_id,
        o.total_amount,
        o.final_amount,
        o.status,
        o.created_at,

        oi.quantity,
        oi.price,
        oi.weight_kg,

        p.name AS product_name,
        p.images AS product_image

     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p ON p.id = oi.product_id
     WHERE o.user_id=?
     ORDER BY o.created_at DESC`,
    [userId],
  );

  res.json({ success: true, orders });
};

// ================= GET ORDER BY ID =================
const getOrderById = async (req, res) => {
  const userId = req.user.id;
  const { id } = req.params;

  const [orders] = await db.execute(
    "SELECT * FROM orders WHERE id=? AND user_id=?",
    [id, userId],
  );

  if (!orders.length) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }

  const [items] = await db.execute(
    "SELECT * FROM order_items WHERE order_id=?",
    [id],
  );

  const [address] = await db.execute(
    "SELECT * FROM order_addresses WHERE order_id=?",
    [id],
  );

  res.json({
    success: true,
    order: orders[0],
    items,
    shipping_address: address[0],
  });
};

// ================= ADMIN GET ALL ORDERS =================
const getAllOrders = async (req, res) => {
  try {
    const [orders] = await db.execute(`
      SELECT
        o.id AS order_id,
        o.total_amount,
        o.final_amount,
        o.status,
        o.created_at,

        u.name,
        u.email,

        oi.quantity,
        oi.price,
        oi.weight_kg,

        p.name AS product_name,
        p.images AS product_image,

        oa.full_name,
        oa.phone,
        oa.address_line1,
        oa.address_line2,
        oa.city,
        oa.state,
        oa.postal_code
      
      FROM orders o

      JOIN users u 
        ON u.id = o.user_id

      JOIN order_items oi 
        ON oi.order_id = o.id

      JOIN products p 
        ON p.id = oi.product_id

      LEFT JOIN order_addresses oa 
        ON oa.order_id = o.id   

      ORDER BY o.created_at DESC
    `);

    res.json({ success: true, orders });
  } catch (error) {
    console.error("GET ORDERS ERROR:", error);
    res.status(500).json({ message: error.message });
  }
};

module.exports = {
  createOrder,
  getMyOrders,
  getOrderById,
  getAllOrders,
};
