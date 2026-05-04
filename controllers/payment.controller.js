const { randomUUID } = require("crypto");
const db = require("../config/db.js");
const phonepeClient = require("../config/phonepe");
const { StandardCheckoutPayRequest } = require("pg-sdk-node");
const { createFinalOrder } = require("../helpers/orderHelper.js");

/* =============CREATE PAYMENT================ */
const createPayment = async (req, res) => {
  try {
    const userId = req.user.id;
    const { checkout_session_id, paymentMethod } = req.body;

    if (!checkout_session_id) {
      return res.status(400).json({ message: "Checkout session required" });
    }

    const [[session]] = await db.execute(
      `SELECT * FROM checkout_sessions
       WHERE id=? AND user_id=? AND status='PENDING'
       AND expires_at > NOW()`,
      [checkout_session_id, userId],
    );

    if (!session) {
      return res.status(400).json({ message: "Invalid or expired session" });
    }

    /* ================= COD FLOW ================= */
    if (paymentMethod === "COD") {
      const conn = await db.getConnection();
      await conn.beginTransaction();

      try {
        const [sessionItems] = await conn.execute(
          "SELECT * FROM checkout_session_items WHERE session_id=?",
          [session.id],
        );

        const orderId = await createFinalOrder(
          conn,
          session.user_id,
          session.final_amount,
          sessionItems,
          session.shipping_address_id,
        );

        for (const item of sessionItems) {
          if (item.is_subscription === 1) {
            const [[plan]] = await conn.execute(
              "SELECT * FROM subscription_plans WHERE id=?",
              [item.plan_id],
            );

            let nextDate = new Date();

            if (item.frequency === "WEEKLY")
              nextDate.setDate(nextDate.getDate() + 7);
            else nextDate.setMonth(nextDate.getMonth() + 1);

            await conn.execute(
              `INSERT INTO subscriptions
               (user_id, product_id, plan_id,
                weight_kg, frequency, payment_type,
                price_per_delivery, total_paid,
                remaining_deliveries,
                status, next_delivery_date)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
              [
                session.user_id,
                item.product_id,
                item.plan_id,
                item.weight_kg,
                item.frequency,
                item.subscription_type,
                item.price,
                item.subscription_type === "PREPAID"
                  ? item.price * plan.deliveries_count
                  : item.price,
                plan.deliveries_count,
                "ACTIVE",
                nextDate,
              ],
            );
          }
        }

        await conn.execute(
          `UPDATE checkout_sessions SET status='COMPLETED' WHERE id=?`,
          [session.id],
        );

        await conn.commit();
        conn.release();

        return res.json({
          success: true,
          message: "Order placed successfully (COD)",
          orderId,
        });
      } catch (err) {
        await conn.rollback();
        conn.release();
        throw err;
      }
    }

    /* ================= PHONEPE FLOW ================= */

    const conn = await db.getConnection();
    await conn.beginTransaction();

    // 🔥 duplicate safe check with lock
    const [[existing]] = await conn.execute(
      `SELECT id FROM payments
       WHERE checkout_session_id=? 
       AND status='PENDING'
       FOR UPDATE`,
      [session.id],
    );

    if (existing) {
      await conn.commit();
      conn.release();
      return res.json({
        success: true,
        message: "Payment already initiated",
      });
    }

    const phonepeOrderId = randomUUID();
    const amountInPaise = Math.round(session.final_amount * 100);

    await conn.execute(
      `INSERT INTO payments
       (user_id, payment_method, phonepe_order_id,
        amount, status, checkout_session_id)
       VALUES (?, 'PHONEPE', ?, ?, 'PENDING', ?)`,
      [userId, phonepeOrderId, session.final_amount, session.id],
    );

    await conn.commit();
    conn.release();

    const redirectUrl = `http://localhost:5000/api/payment/verify?ref=${phonepeOrderId}`;

    const request = StandardCheckoutPayRequest.builder()
      .merchantOrderId(phonepeOrderId)
      .amount(amountInPaise)
      .redirectUrl(redirectUrl)
      .build();

    const response = await phonepeClient.pay(request);

    return res.json({
      success: true,
      checkoutUrl: response.redirectUrl,
    });
  } catch (err) {
    console.error("PAYMENT CREATE ERROR ❌", err);
    return res.status(500).json({ message: "Payment failed" });
  }
};

/* ==============VERIFY PAYMENT============= */
const verifyPayment = async (req, res) => {
  const conn = await db.getConnection();

  try {
    const { ref } = req.query;
    if (!ref) return res.redirect("/payment-failed");

    await conn.beginTransaction();

    const [[payment]] = await conn.execute(
      "SELECT * FROM payments WHERE phonepe_order_id=? FOR UPDATE",
      [ref],
    );

    if (!payment) {
      await conn.rollback();
      return res.redirect("/payment-failed");
    }

    // If already success
    if (payment.status === "SUCCESS") {
      await conn.commit();
      return res.redirect("/payment-success");
    }

    const response = await phonepeClient.getOrderStatus(ref);

    console.log("PHONEPE RESPONSE:", response);

    const paymentState =
      response?.state?.toUpperCase() || response?.data?.state?.toUpperCase();

    if (!paymentState) {
      await conn.rollback();
      return res.redirect("/payment-failed");
    }

    if (paymentState !== "COMPLETED" && paymentState !== "SUCCESS") {
      await conn.execute(`UPDATE payments SET status='FAILED' WHERE id=?`, [
        payment.id,
      ]);
      await conn.commit();
      return res.redirect("/payment-failed");
    }

    const txnId =
      response?.paymentDetails?.[0]?.transactionId ||
      response?.data?.paymentDetails?.[0]?.transactionId ||
      null;

    const instrumentType =
      response?.paymentDetails?.[0]?.paymentMode ||
      response?.data?.paymentDetails?.[0]?.paymentMode ||
      null;

    await conn.execute(
      `UPDATE payments 
       SET status='SUCCESS',
           phonepe_txn_id=?,
           instrument_type=?
       WHERE id=?`,
      [txnId, instrumentType, payment.id],
    );

    const [[session]] = await conn.execute(
      `SELECT * FROM checkout_sessions WHERE id=? FOR UPDATE`,
      [payment.checkout_session_id],
    );

    // ✅ STOP DUPLICATE ORDER
    const [[existingOrder]] = await conn.execute(
      "SELECT id FROM orders WHERE checkout_session_id=?",
      [session.id],
    );

    if (existingOrder) {
      await conn.commit();
      return res.redirect("/payment-success");
    }

    if (!session || session.status !== "PENDING") {
      await conn.commit();
      return res.redirect("/payment-success");
    }

    const [sessionItems] = await conn.execute(
      "SELECT * FROM checkout_session_items WHERE session_id=?",
      [session.id],
    );

    const orderId = await createFinalOrder(
      conn,
      session.user_id,
      session.final_amount,
      sessionItems,
      session.shipping_address_id,
    );

    // 🔥 SAFE SUBSCRIPTION INSERT
    for (const item of sessionItems) {
      if (item.is_subscription === 1) {
        const [[plan]] = await conn.execute(
          "SELECT * FROM subscription_plans WHERE id=?",
          [item.plan_id],
        );

        if (!plan) {
          throw new Error("Subscription plan not found");
        }

        let nextDate = new Date();

        if (item.frequency === "WEEKLY")
          nextDate.setDate(nextDate.getDate() + 7);
        else nextDate.setMonth(nextDate.getMonth() + 1);

        await conn.execute(
          `INSERT INTO subscriptions
           (user_id, product_id, plan_id,
            weight_kg, frequency, payment_type,
            price_per_delivery, total_paid,
            remaining_deliveries,
            status, next_delivery_date)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            session.user_id,
            item.product_id,
            item.plan_id || null,
            item.weight_kg || null, // ✅ FIXED HERE
            item.frequency || "MONTHLY",
            item.subscription_type || "PREPAID",
            item.price || 0,
            item.subscription_type === "PREPAID"
              ? item.price * plan.deliveries_count
              : item.price,
            plan.deliveries_count || 1,
            "ACTIVE",
            nextDate,
          ],
        );
      }
    }

    await conn.execute(
      `UPDATE checkout_sessions SET status='COMPLETED' WHERE id=?`,
      [session.id],
    );

    await conn.execute(`UPDATE payments SET order_id=? WHERE id=?`, [
      orderId,
      payment.id,
    ]);

    await conn.commit();
    return res.redirect("/payment-success");
  } catch (err) {
    await conn.rollback();
    console.error("VERIFY ERROR ❌", err);
    return res.redirect("/payment-failed");
  } finally {
    conn.release();
  }
};

/* Verify subscription payment (for autopay) */
const verifySubscriptionPayment = async (req, res) => {
  const conn = await db.getConnection();

  try {
    const { ref } = req.query;
    if (!ref) return res.redirect("/payment-failed");

    await conn.beginTransaction();

    const [[payment]] = await conn.execute(
      `SELECT p.*, 
          s.frequency, 
          s.price_per_delivery, 
          s.user_id as sub_user_id,
          s.product_id,
          s.weight_kg,
          pr.category_level_1
   FROM payments p
   JOIN subscriptions s ON s.id = p.subscription_id
   JOIN products pr ON pr.id = s.product_id
   WHERE p.phonepe_order_id = ? FOR UPDATE`,
      [ref],
    );

    if (!payment) {
      await conn.rollback();
      return res.redirect("/payment-failed");
    }

    if (payment.status === "SUCCESS") {
      await conn.commit();
      return res.redirect("/payment-success");
    }

    // PhonePe se status check karo
    const response = await phonepeClient.getOrderStatus(ref);
    const paymentState = response?.state?.toUpperCase();

    if (paymentState !== "COMPLETED" && paymentState !== "SUCCESS") {
      await conn.execute(`UPDATE payments SET status='FAILED' WHERE id=?`, [
        payment.id,
      ]);
      await conn.commit();
      return res.redirect("/payment-failed");
    }

    // txnId aur instrumentType sahi path se lo
    const txnId = response?.paymentDetails?.[0]?.transactionId || null;
    const instrumentType = response?.paymentDetails?.[0]?.paymentMode || null;

    // Payment success 
    await conn.execute(
      `UPDATE payments 
       SET status='SUCCESS',
           phonepe_txn_id=?,
           instrument_type=?
       WHERE id=?`,
      [txnId, instrumentType, payment.id],
    );

    // Subscription ACTIVE 
    await conn.execute(
      `UPDATE subscriptions 
       SET status='ACTIVE', total_paid=?
       WHERE id=?`,
      [payment.amount, payment.subscription_id],
    );

    // Order banao aur insertId lo
    const [orderResult] = await conn.execute(
      `INSERT INTO orders (user_id, total_amount, final_amount)
   VALUES (?,?,?)`,
      [
        payment.sub_user_id,
        payment.price_per_delivery,
        payment.price_per_delivery,
      ],
    );

    // GST fetch karo
    const [[gstRow]] = await conn.execute(
      `SELECT gst_percent FROM categories 
   WHERE LOWER(name) = LOWER(?)
   LIMIT 1`,
      [payment.category_level_1],
    );

    const gstPercent = gstRow?.gst_percent || 0;
    const gstAmount = +(
      (payment.price_per_delivery * gstPercent) /
      100
    ).toFixed(2);

    // order_items mein GST ke saath insert karo
    await conn.execute(
      `INSERT INTO order_items (order_id, product_id, quantity, weight_kg, price, gst_percent, gst_amount)
   VALUES (?, ?, 1, ?, ?, ?, ?)`,
      [
        orderResult.insertId,
        payment.product_id,
        payment.weight_kg,
        payment.price_per_delivery,
        gstPercent,
        gstAmount,
      ],
    );

    // Payment mein order_id update karo
    await conn.execute(`UPDATE payments SET order_id=? WHERE id=?`, [
      orderResult.insertId,
      payment.id,
    ]);

    // Next delivery date aage badhao
    const intervalType = payment.frequency === "WEEKLY" ? "DAY" : "MONTH";
    const intervalValue = payment.frequency === "WEEKLY" ? 7 : 1;

    await conn.execute(
      `UPDATE subscriptions
       SET next_delivery_date = DATE_ADD(next_delivery_date, INTERVAL ${intervalValue} ${intervalType})
       WHERE id = ?`,
      [payment.subscription_id],
    );

    await conn.commit();
    return res.redirect("/payment-success");
  } catch (err) {
    await conn.rollback();
    console.error("VERIFY SUBSCRIPTION ERROR ❌", err);
    return res.redirect("/payment-failed");
  } finally {
    conn.release();
  }
};
/* GET ALL PAYMENTS */
const getAllPayments = async (req, res) => {
  const [rows] = await db.execute(
    `SELECT 
      p.*, 
      o.user_id,
      u.name AS user_name
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     JOIN users u ON u.id = o.user_id
     ORDER BY p.created_at DESC`,
  );
  res.json(rows);
};

/* REFUND PAYMENT*/
const refundPayment = async (req, res) => {
  const { paymentId } = req.body;

  const [[payment]] = await db.execute(`SELECT * FROM payments WHERE id=?`, [
    paymentId,
  ]);

  if (!payment || payment.status !== "SUCCESS") {
    return res.status(400).json({ message: "Refund not allowed" });
  }

  await db.execute(`UPDATE payments SET status='REFUNDED' WHERE id=?`, [
    paymentId,
  ]);

  res.json({ success: true, message: "Refund initiated" });
};

module.exports = {
  createPayment,
  verifyPayment,
  getAllPayments,
  refundPayment,
  verifySubscriptionPayment,
};
