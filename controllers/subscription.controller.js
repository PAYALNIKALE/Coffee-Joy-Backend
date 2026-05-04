const db = require("../config/db.js");
const { randomUUID } = require("crypto");
const phonepeClient = require("../config/phonepe");
const { StandardCheckoutPayRequest } = require("pg-sdk-node");

exports.createSubscription = async (req, res) => {
  const conn = await db.getConnection();
  try {
    if (req.user.role === "seller") {
      return res.status(403).json({ message: "Seller cannot subscribe" });
    }

    const { product_id, plan_id, weight_kg, payment_type } = req.body;

    if (!product_id || !plan_id || !weight_kg || !payment_type) {
      return res.status(400).json({ message: "product_id, plan_id, weight_kg, payment_type are required" });
    }

    if (!["PREPAID", "AUTOPAY"].includes(payment_type.toUpperCase())) {
      return res.status(400).json({ message: "payment_type must be PREPAID or AUTOPAY" });
    }

    // Validate product
    const [productRows] = await conn.execute(
      "SELECT * FROM products WHERE id=? AND is_subscribable=1",
      [product_id]
    );
    if (!productRows.length) return res.status(400).json({ message: "Invalid product" });
    const product = productRows[0];
    const weights = JSON.parse(product.weights || "[]");

    const weight_grams = Math.round(parseFloat(weight_kg) * 1000);
    const selectedWeight = weights.find(w => w.weight_grams === weight_grams);
    if (!selectedWeight || !selectedWeight.in_stock) {
      return res.status(400).json({ message: "Invalid or out-of-stock weight" });
    }

    // Validate plan
    const [planRows] = await conn.execute(
      "SELECT * FROM subscription_plans WHERE id=? AND is_active=1",
      [plan_id]
    );
    if (!planRows.length) return res.status(400).json({ message: "Invalid plan" });
    const plan = planRows[0];

    if (plan.category_level_1?.trim().toLowerCase() !== product.category_level_1?.trim().toLowerCase()) {
      return res.status(400).json({ message: "Plan not valid for this product category" });
    }

    // Calculate price
    const productBasePrice = selectedWeight.discount_price || selectedWeight.price;
    const discountAmount = (productBasePrice * plan.discount_percent) / 100;
    const pricePerDelivery = +(productBasePrice - discountAmount).toFixed(2);
    const totalAmount = payment_type.toUpperCase() === "PREPAID"
      ? +(pricePerDelivery * plan.deliveries_count).toFixed(2)
      : pricePerDelivery; // AUTOPAY = sirf pehli delivery ka charge

    // Frequency
    const frequency = plan.frequency?.toUpperCase() || "WEEKLY";
    const nextDeliveryDate = new Date();
    if (frequency === "MONTHLY") {
      nextDeliveryDate.setMonth(nextDeliveryDate.getMonth() + 1);
    } else {
      nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);
    }
    const nextDeliveryStr = nextDeliveryDate.toISOString().split("T")[0];

    await conn.beginTransaction();

    // Pehle pending subscription banao
    const [result] = await conn.execute(
      `INSERT INTO subscriptions 
       (user_id, product_id, plan_id, weight_kg, frequency, payment_type,
        price_per_delivery, total_paid, remaining_deliveries, next_delivery_date, status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        req.user.id,
        product_id,
        plan_id,
        parseFloat(weight_kg),
        frequency,
        payment_type.toUpperCase(),
        pricePerDelivery,
        0,                      // total_paid abhi 0, payment ke baad update hoga
        plan.deliveries_count,
        nextDeliveryStr,
        "PENDING"               // ACTIVE nahi, PENDING rakho jab tak payment na ho
      ]
    );

    const subscriptionId = result.insertId;

    // PhonePe payment link banao
const phonepeOrderId = randomUUID();

await conn.commit(); // pehle commit karo

const redirectUrl = `${process.env.BACKEND_URL}/api/payment/verify-subscription?ref=${phonepeOrderId}`;

const request = StandardCheckoutPayRequest.builder()
  .merchantOrderId(phonepeOrderId)
  .amount(Math.round(totalAmount * 100))
  .redirectUrl(redirectUrl)
  .build();

const response = await phonepeClient.pay(request); // pehle response lo


// ab checkout_url ke saath insert karo
await db.execute(
  `INSERT INTO payments
   (user_id, payment_method, phonepe_order_id, amount, status, subscription_id, checkout_url)
   VALUES (?, 'PHONEPE', ?, ?, 'PENDING', ?, ?)`,
  [req.user.id, phonepeOrderId, totalAmount, subscriptionId, response.redirectUrl]
);
    // console.log("PHONEPE FULL RESPONSE:", JSON.stringify(response, null, 2));

    return res.json({
      success: true,
      checkoutUrl: response.redirectUrl,
      subscription_id: subscriptionId
    });

  } catch (err) {
    await conn.rollback();
    console.error("Create Subscription Error:", err);
    res.status(500).json({ message: err.message });
  } finally {
    conn.release();
  }
};

/* ================= GET SUBSCRIBABLE PRODUCTS ================= */
exports.getSubscribableProducts = async (req, res) => {
  try {
    const { category } = req.query;

    let query = `
      SELECT *
      FROM products
      WHERE is_subscribable = 1
    `;

    const params = [];

    if (category) {
      query += " AND LOWER(category_level_1) = LOWER(?)";
      params.push(category);
    }

    const [rows] = await db.execute(query, params);

    const formatted = rows.map((p) => ({
      ...p,
      weights: JSON.parse(p.weights || "[]"),
    }));

    res.json(formatted);

  } catch (err) {
    console.error("Get Subscribable Products Error:", err);
    res.status(500).json({ message: "Server error" });
  }
};


/* ================= PREVIEW SUBSCRIPTION ================= */
exports.previewSubscription = async (req, res) => {
  try {
    if (req.user.role === "seller") {
      return res.status(403).json({ message: "Seller cannot subscribe" });
    }

    const { product_id, plan_id, weight_grams } = req.body;

    const [productRows] = await db.execute(
      "SELECT * FROM products WHERE id=? AND is_subscribable=1",
      [product_id]
    );

    if (!productRows.length)
      return res.status(400).json({ message: "Invalid product" });

    const product = productRows[0];
    const weights = JSON.parse(product.weights || "[]");

    const selectedWeight = weights.find(
      (w) => w.weight_grams === Number(weight_grams)
    );

    if (!selectedWeight || !selectedWeight.in_stock)
      return res.status(400).json({ message: "Invalid weight" });

    const [planRows] = await db.execute(
      `SELECT *
       FROM subscription_plans
       WHERE id=? AND is_active=1`,
      [plan_id]
    );

    if (!planRows.length)
      return res.status(400).json({ message: "Invalid plan" });

    const plan = planRows[0];

    if (
      plan.category_level_1?.trim().toLowerCase() !==
      product.category_level_1?.trim().toLowerCase()
    ) {
      return res
        .status(400)
        .json({ message: "Plan not valid for this product" });
    }

    const productBasePrice =
      selectedWeight.discount_price || selectedWeight.price;

    const discountAmount =
      (productBasePrice * plan.discount_percent) / 100;

    const finalPricePerDelivery =
      +(productBasePrice - discountAmount).toFixed(2);

    const totalIfPrepaid =
      +(finalPricePerDelivery * plan.deliveries_count).toFixed(2);

    res.json({
      product_base_price: productBasePrice,
      discount_percent: plan.discount_percent,
      discount_amount: +discountAmount.toFixed(2),
      final_price_per_delivery: finalPricePerDelivery,
      deliveries: plan.deliveries_count,
      total_if_prepaid: totalIfPrepaid,
    });

  } catch (err) {
    console.error("Preview Error:", err);
    res.status(500).json({ message: err.message });
  }
};

/* ================= Update User Subscription Status ================= */
exports.updateUserSubscriptionStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  // Users can only pause or cancel — not manually complete
  const allowedStatuses = ["PAUSED", "CANCELLED"];
  if (!allowedStatuses.includes(status?.toUpperCase())) {
    return res.status(400).json({ 
      message: "Status must be PAUSED or CANCELLED" 
    });
  }

  const [result] = await db.execute(
    `UPDATE subscriptions 
     SET status=? 
     WHERE id=? AND user_id=? AND status='ACTIVE'`,
    [status.toUpperCase(), id, req.user.id]
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ message: "Subscription not found or already inactive" });
  }

  res.json({ message: "Subscription updated" });
};

exports.getMySubscriptions = async (req, res) => {
  const [rows] = await db.execute(
    `SELECT 
        s.id,
        s.frequency,
        s.payment_type,
        s.subscription_type,
        s.price_per_delivery,
        s.total_paid,
        s.remaining_deliveries,
        s.next_delivery_date,
        s.status,          -- real status from DB, not hardcoded
        p.name AS product_name,
        p.image_url AS product_image,
        sp.name AS plan_name,
        sp.deliveries_count
     FROM subscriptions s
     JOIN products p ON s.product_id = p.id
     LEFT JOIN subscription_plans sp ON s.plan_id = sp.id
     WHERE s.user_id = ?
     ORDER BY s.id DESC`,
    [req.user.id]
  );
  res.json(rows);
};

// GET /subscription/plans?category=COFFEE
exports.getActivePlans = async (req, res) => {
  try {
    let { category } = req.query;

    let query = `
      SELECT id, name, display_label, deliveries_count, discount_percent, display_price, category_level_1
      FROM subscription_plans
      WHERE is_active = 1
    `;

    const params = [];

    if (category) {
      category = String(category).trim(); // <-- safe
      query += " AND LOWER(category_level_1) = LOWER(?)";
      params.push(category);
    }

    console.log("Executing query:", query);
    console.log("With params:", params);

    const [rows] = await db.execute(query, params);

    console.log("Rows fetched:", rows);

    res.json(rows || []);
  } catch (err) {
    console.error("Get Active Plans Error:", err); // <-- full error
    res.status(500).json({ message: err.message });
  }
};



/* ================= GET PLAN BY ID ================= */
exports.getPlanById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await db.execute(
      `SELECT id, name, display_label, deliveries_count, discount_percent, display_price, category_level_1, is_active
       FROM subscription_plans
       WHERE id = ?`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ message: "Plan not found" });
    }

    res.json(rows[0]);

  } catch (error) {
    console.error("Get Plan By ID Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};




//--------------------------ADMIN-------------------------//

exports.createPlan = async (req, res) => {
  try {
    const {
      name,
      display_label,
      category_level_1,
      deliveries_count,
      discount_percent,
		frequency,
  subscription_type
    } = req.body;

    if (!name || !category_level_1 || !deliveries_count) {
      return res.status(400).json({
        message: "name, category_level_1 and deliveries_count are required"
      });
    }

    await db.execute(
      `INSERT INTO subscription_plans
   (name, display_label, category_level_1, deliveries_count, discount_percent, frequency, subscription_type, is_active)
   VALUES (?,?,?,?,?,?,?,1)`,
      [
        name.trim(),
        display_label ?? null,
        category_level_1,
        deliveries_count,
        discount_percent ?? 0 ,
		  frequency || "weekly",
    subscription_type || "prepaid"
      ]
    );

    res.json({ message: "Plan created successfully" });

  } catch (error) {
    console.error("Create Plan Error:", error);
    res.status(500).json({ message: "Server Error" });
  }
};


exports.updatePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, deliveries_count, discount_percent } = req.body;

    await db.execute(
      `UPDATE subscription_plans
       SET name=?, deliveries_count=?, discount_percent=?
       WHERE id=?`,
      [
        name ?? null,
        deliveries_count ?? null,
        discount_percent ?? null,
        id
      ]
    );

    res.json({ message: "Plan updated" });

  } catch (error) {
    console.error("Update Plan Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.deletePlan = async (req, res) => {
  const { id } = req.params;

  await db.execute(
    `UPDATE subscription_plans
     SET is_active=0
     WHERE id=?`,
    [id]
  );

  res.json({ message: "Plan deleted" });
};

exports.getPlans = async (req, res) => {
  const [rows] = await db.execute(
    "SELECT * FROM subscription_plans WHERE is_active=1"
  );
  res.json(rows);
};

exports.getSellerSubscriptions = async (req, res) => {
  try {
    const [rows] = await db.execute(
      `SELECT s.*, u.email,u.name AS user_name, p.name as product_name
       FROM subscriptions s
       JOIN users u ON s.user_id=u.id
       JOIN products p ON s.product_id=p.id
       ORDER BY s.id DESC`
    );

    res.json(rows);

  } catch (error) {
    console.error("Seller Subscriptions Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

