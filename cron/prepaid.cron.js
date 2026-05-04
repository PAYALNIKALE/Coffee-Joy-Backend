const cron = require("node-cron");
const db = require("../config/db");

cron.schedule("0 0 * * *", async () => {
  console.log("📦 PREPAID DELIVERY CRON STARTED");

  const conn = await db.getConnection();

  try {
    const [subs] = await conn.execute(
      `SELECT *
       FROM subscriptions
       WHERE subscription_type='PREPAID'
       AND status='ACTIVE'
       AND remaining_deliveries > 0
       AND next_delivery_date <= CURDATE()`,
    );

    for (const sub of subs) {
      try {
        await conn.beginTransaction();

        await conn.execute(
          `INSERT INTO orders (user_id, total_amount, final_amount) VALUES (?,?,?)`,
          [sub.user_id, sub.price_per_delivery, sub.price_per_delivery],
        );

        const intervalType = sub.frequency === "WEEKLY" ? "DAY" : "MONTH";
        const intervalValue = sub.frequency === "WEEKLY" ? 7 : 1;

        await conn.execute(
          `UPDATE subscriptions
           SET remaining_deliveries = remaining_deliveries - 1,
               next_delivery_date = DATE_ADD(next_delivery_date, INTERVAL ? ${intervalType})
           WHERE id=?`,
          [intervalValue, sub.id],
        );

        if (sub.remaining_deliveries - 1 === 0) {
          await conn.execute(
            `UPDATE subscriptions SET status='COMPLETED' WHERE id=?`,
            [sub.id],
          );
        }

        await conn.commit();
        console.log("📦 PREPAID DELIVERED:", sub.id);
      } catch (err) {
        await conn.rollback();
        console.error("❌ PREPAID FAILED:", sub.id, err);
      }
    }
  } catch (err) {
    console.error("❌ PREPAID CRON ERROR", err);
  } finally {
    conn.release();
  }
});
