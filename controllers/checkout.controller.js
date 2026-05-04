const db = require("../config/db.js");

const createCheckoutSession = async (req, res) => {
  const userId = req.user.id;
  const { items = [], coupon_code, shipping_address_id } = req.body;

  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    let orderItems = [];

    /* ==========================================
       1️⃣ DIRECT BUY FLOW
    ========================================== */
    if (Array.isArray(items) && items.length > 0) {
      for (const item of items) {
        const [products] = await conn.execute(
          `SELECT p.id, p.name, p.weights, c.gst_percent
           FROM products p
           JOIN categories c ON p.category_id = c.id
           WHERE p.id=?`,
          [item.product_id],
        );

        if (!products.length) {
          throw new Error("Invalid product");
        }

        const product = products[0];
        const weights = JSON.parse(product.weights || "[]");

        const variant = weights.find(
          (v) => Number(v.weight_kg) === Number(item.weight_kg),
        );

        if (!variant) {
          throw new Error("Weight variant not found");
        }

        if (!variant.in_stock || variant.quantity < item.quantity) {
          throw new Error(`${product.name} is out of stock`);
        }

        // ALWAYS base price lo
        let price = variant.price;

        // agar product discount hai → apply karo
        if (variant.discount_price != null) {
          price = variant.discount_price;
        }

        /* ⭐ SUBSCRIPTION PLAN DISCOUNT */
        if (Number(item.is_subscription) === 1 && item.plan_id) {
          const [planRows] = await conn.execute(
            `SELECT discount_percent, deliveries_count
     FROM subscription_plans
     WHERE id=? AND is_active=1`,
            [item.plan_id],
          );

          if (!planRows.length) throw new Error("Invalid plan");

          const plan = planRows[0];

          console.log("PLAN %:", plan.discount_percent);

          const planDiscount = (price * plan.discount_percent) / 100;

          price = +(price - planDiscount).toFixed(2);

          item.delivery_count = plan.deliveries_count;
        }
        const baseAmount = price * item.quantity;
        const gstPercent = product.gst_percent;
        const gstAmount = (baseAmount * gstPercent) / 100;
        const totalWithGst = baseAmount + gstAmount;

        orderItems.push({
          product_id: product.id,
          weight_kg: item.weight_kg,
          quantity: item.quantity,
          price,

          base_amount: baseAmount, // ⭐ NEW IMPORTANT

          gst_percent: gstPercent,
          gst_amount: gstAmount,
          total_with_gst: totalWithGst,

          is_subscription: item.is_subscription || 0,
          plan_id: item.plan_id || null,
          subscription_type: item.subscription_type || null,
          delivery_count: item.delivery_count || null,
        });
      }
    } else {
      /* ==========================================
       2️⃣ CART FLOW
    ========================================== */
      const [cart] = await conn.execute(
        "SELECT id FROM carts WHERE user_id=?",
        [userId],
      );

      if (!cart.length) {
        throw new Error("Cart not found");
      }

      const [cartItems] = await conn.execute(
        `SELECT ci.*, p.weights, c.gst_percent
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         JOIN categories c ON p.category_id = c.id
         WHERE ci.cart_id=?`,
        [cart[0].id],
      );

      if (!cartItems.length) {
        throw new Error("Cart empty");
      }

      for (const item of cartItems) {
        const weights = JSON.parse(item.weights || "[]");

        const variant = weights.find(
          (v) => Number(v.weight_kg) === Number(item.weight_kg),
        );

        if (!variant || !variant.in_stock || variant.quantity < item.quantity) {
          throw new Error("Stock changed. Please retry.");
        }

        const baseAmount = item.price * item.quantity;
        const gstAmount = (baseAmount * item.gst_percent) / 100;
        const totalWithGst = baseAmount + gstAmount;

        orderItems.push({
          product_id: item.product_id,
          weight_kg: item.weight_kg,
          quantity: item.quantity,
          price: item.price,

          base_amount: baseAmount, // ⭐ ADD

          gst_percent: item.gst_percent,
          gst_amount: gstAmount,
          total_with_gst: totalWithGst,

          is_subscription: item.is_subscription || 0,
          plan_id: item.plan_id || null,
          subscription_type: item.subscription_type || null,
          delivery_count: item.delivery_count || null,
        });
      }
    }

    /* ==========================================
       3️⃣ CALCULATE TOTALS
    ========================================== */
    let subtotal = 0;
    let totalGst = 0;

    orderItems.forEach((i) => {
      subtotal += i.base_amount;
      totalGst += i.gst_amount;
    });

    let grandTotal = subtotal + totalGst;

    /* ==========================================
       4️⃣ COUPON
    ========================================== */
    let discount = 0;

    if (coupon_code) {
      const [rows] = await conn.execute(
        `SELECT * FROM coupons
         WHERE coupon_code=? 
         AND is_active=1
         AND CURDATE() BETWEEN valid_from AND valid_till`,
        [coupon_code],
      );

      if (!rows.length) {
        throw new Error("Invalid coupon");
      }

      const coupon = rows[0];

      if (grandTotal < coupon.min_cart_amount) {
        throw new Error(`Minimum ₹${coupon.min_cart_amount} required`);
      }

      if (coupon.coupon_type === "DISCOUNT") {
        discount = (grandTotal * coupon.discount_value) / 100;

        if (coupon.max_discount && discount > coupon.max_discount) {
          discount = coupon.max_discount;
        }
      }

      if (coupon.coupon_type === "GIFT") {
        discount = coupon.discount_value;
      }

      if (discount > grandTotal) discount = grandTotal;

      grandTotal -= discount;
    }

    /* ==========================================
       5️⃣ VALIDATE ADDRESS
    ========================================== */
    const [addr] = await conn.execute(
      "SELECT * FROM shipping_addresses WHERE id=? AND user_id=?",
      [shipping_address_id, userId],
    );

    if (!addr.length) {
      throw new Error("Invalid shipping address");
    }

    /* ==========================================
       6️⃣ CREATE CHECKOUT SESSION
    ========================================== */
    const [sessionResult] = await conn.execute(
      `INSERT INTO checkout_sessions
       (user_id, shipping_address_id, subtotal, discount, final_amount, coupon_code, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE))`,
      [
        userId,
        shipping_address_id,
        subtotal + totalGst,
        discount,
        grandTotal,
        coupon_code || null,
      ],
    );

    const sessionId = sessionResult.insertId;

    /* ==========================================
       7️⃣ INSERT SESSION ITEMS
    ========================================== */
    for (const item of orderItems) {
      await conn.execute(
        `INSERT INTO checkout_session_items
   (session_id, product_id, weight_kg, quantity, price,
    gst_percent, gst_amount,
    is_subscription, plan_id, subscription_type, delivery_count)
   VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [
          sessionId,
          item.product_id,
          item.weight_kg,
          item.quantity,
          item.price,
          item.gst_percent,
          item.gst_amount,
          item.is_subscription,
          item.plan_id,
          item.subscription_type,
          item.delivery_count,
        ],
      );
    }

    await conn.commit();

    return res.json({
      success: true,
      checkout_session_id: sessionId,
      subtotal,
      total_gst: totalGst,
      discount,
      final_amount: grandTotal,
      expires_in: "15 minutes",
    });
  } catch (err) {
    await conn.rollback();
    console.error("Checkout Session Error:", err.message);
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  } finally {
    conn.release();
  }
};

const getCheckoutPreview = async (req, res) => {
  const userId = req.user.id;
  const { session_id } = req.params;

  const conn = await db.getConnection();

  try {
    /* ==========================================
       1️⃣ GET SESSION (WITH EXPIRY CHECK)
    ========================================== */
    const [sessions] = await conn.execute(
      `SELECT *
       FROM checkout_sessions
       WHERE id=? 
       AND user_id=? 
       AND expires_at > NOW()`,
      [session_id, userId],
    );

    if (!sessions.length) {
      return res.status(404).json({
        success: false,
        message: "Checkout session not found or expired",
      });
    }

    const session = sessions[0];

    /* ==========================================
       2️⃣ GET SESSION ITEMS WITH PRODUCT DETAILS
    ========================================== */
    const [items] = await conn.execute(
      `SELECT 
          csi.*,
          p.name AS product_name,
          p.images AS product_image
       FROM checkout_session_items csi
       JOIN products p ON p.id = csi.product_id
       WHERE csi.session_id=?`,
      [session_id],
    );

    if (!items.length) {
      return res.status(400).json({
        success: false,
        message: "No items in session",
      });
    }

    /* ==========================================
       3️⃣ CALCULATE TOTALS SAFELY
    ========================================== */
    let subtotal = 0;
    let totalGst = 0;

    items.forEach((item) => {
      subtotal += Number(item.price) * Number(item.quantity);
      totalGst += Number(item.gst_amount);
    });

    const discount = Number(session.discount || 0);
    const finalAmount = subtotal + totalGst - discount;

    /* ==========================================
       4️⃣ RETURN CLEAN RESPONSE
    ========================================== */
    return res.json({
      success: true,
      checkout_session_id: Number(session.id),
      subtotal: Number(subtotal.toFixed(2)),
      total_gst: Number(totalGst.toFixed(2)),
      discount: Number(discount.toFixed(2)),
      final_amount: Number(finalAmount.toFixed(2)),
      expires_at: session.expires_at,
      expires_in: "15 minutes",

      items: items.map((item) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        product_image: item.product_image,
        weight_kg: item.weight_kg,
        quantity: item.quantity,
        price: Number(item.price),
        gst_percent: Number(item.gst_percent),
        gst_amount: Number(item.gst_amount),

        is_subscription: item.is_subscription,
        plan_id: item.plan_id,
        subscription_type: item.subscription_type,
        delivery_count: item.delivery_count,
      })),
    });
  } catch (err) {
    console.error("Checkout Preview Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Something went wrong",
    });
  } finally {
    conn.release();
  }
};

module.exports = { createCheckoutSession, getCheckoutPreview };
