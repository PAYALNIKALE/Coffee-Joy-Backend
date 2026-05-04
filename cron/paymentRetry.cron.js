const cron = require("node-cron");
const db = require("../config/db");
const phonepeClient = require("../config/phonepe");

cron.schedule("*/10 * * * *", async () => {
  console.log("🔄 PAYMENT RETRY CRON");

  const [payments] = await db.execute(
    `SELECT * FROM payments
     WHERE payment_method='PHONEPE'
     AND status='FAILED'
     AND retry_count < 3`
  );

  for (const pay of payments) {
    try {
      const response = await phonepeClient.getOrderStatus(pay.phonepe_order_id);

      if (response?.state === "COMPLETED") {
        await db.execute(
          `UPDATE payments SET status='SUCCESS' WHERE id=?`,
          [pay.id]
        );
      } else {
        await db.execute(
          `UPDATE payments
           SET retry_count = retry_count + 1
           WHERE id=?`,
          [pay.id]
        );
      }

    } catch (e) {
      console.error("❌ RETRY FAILED:", pay.id);
    }
  }
});