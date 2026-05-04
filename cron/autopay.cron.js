const cron = require("node-cron");
const { randomUUID } = require("crypto");
const db = require("../config/db");
const phonepeClient = require("../config/phonepe");
const { StandardCheckoutPayRequest } = require("pg-sdk-node");

cron.schedule("0 8 * * *", async () => {
  console.log("🔁 AUTOPAY REMINDER CRON STARTED");
  const conn = await db.getConnection();

  try {
    // Kal ya aaj deliver hone wali AUTOPAY subscriptions
    const [subs] = await conn.execute(
      `SELECT s.*, u.email, u.name as user_name, p.name as product_name
       FROM subscriptions s
       JOIN users u ON s.user_id = u.id
       JOIN products p ON s.product_id = p.id
       WHERE s.payment_type = 'AUTOPAY'
       AND s.status = 'ACTIVE'
       AND s.next_delivery_date <= CURDATE()`
    );
    console.log("AUTOPAY SUBS FOUND:", subs.length, subs);

    for (const sub of subs) {
      try {
        await conn.beginTransaction();

        // Already pending payment hai toh skip karo
        const [[existingPending]] = await conn.execute(
          `SELECT id FROM payments 
           WHERE subscription_id = ? AND status = 'PENDING'`,
          [sub.id]
        );

        if (existingPending) {
          await conn.commit();
          continue;
        }

        // PhonePe payment link banao
        const phonepeOrderId = randomUUID();

        await conn.execute(
          `INSERT INTO payments
           (user_id, payment_method, phonepe_order_id, amount, status, subscription_id)
           VALUES (?, 'PHONEPE', ?, ?, 'PENDING', ?)`,
          [sub.user_id, phonepeOrderId, sub.price_per_delivery, sub.id]
        );

        const redirectUrl = `${process.env.BACKEND_URL}/api/payment/verify-subscription?ref=${phonepeOrderId}`;

        const request = StandardCheckoutPayRequest.builder()
          .merchantOrderId(phonepeOrderId)
          .amount(Math.round(sub.price_per_delivery * 100))
          .redirectUrl(redirectUrl)
          .build();

        const response = await phonepeClient.pay(request);

        // Payment link save karo taaki email mein bhej sako
        await conn.execute(
          `UPDATE payments SET checkout_url = ? WHERE phonepe_order_id = ?`,
          [response.redirectUrl, phonepeOrderId]
        );

        await conn.commit();
        console.log(`✅ Payment link created for sub ${sub.id}: ${response.redirectUrl}`);

        // TODO: Email/SMS bhejo user ko is link ke saath
        // await sendEmail(sub.email, sub.user_name, sub.product_name, response.redirectUrl);

      } catch (err) {
        await conn.rollback();
        console.error("❌ AUTOPAY LINK FAILED for sub:", sub.id, err);
      }
    }

  } catch (err) {
    console.error("❌ AUTOPAY CRON ERROR", err);
  } finally {
    conn.release();
  }
});