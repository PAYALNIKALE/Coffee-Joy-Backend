const db = require("../config/db.js");
const logger = require("../config/logger.js");

/* =========================
   HELPER: GET OR CREATE CART
========================= */
const getOrCreateCart = async (userId) => {
  const [rows] = await db.execute(
    "SELECT id FROM carts WHERE user_id = ?",
    [userId]
  );

  if (rows.length > 0) {
    return rows[0];
  }

  const [result] = await db.execute(
    "INSERT INTO carts (user_id) VALUES (?)",
    [userId]
  );

  return { id: result.insertId };
};

/* =========================
   ADD TO CART
========================= */
const addToCart = async (req, res) => {
  try {
    const userId = req.user?.id;
    const { product_id, weight_kg, quantity = 1 } = req.body;

    // 🔒 HARD VALIDATION (NO UNDEFINED POSSIBLE)
    if (userId == null) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    if (product_id == null || weight_kg == null) {
      return res.status(400).json({
        success: false,
        message: "product_id and weight_kg are required"
      });
    }

    if (Number(quantity) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be greater than zero"
      });
    }

    /* ---------- PRODUCT + WEIGHTS ---------- */
    const [products] = await db.execute(
      "SELECT weights FROM products WHERE id = ?",
      [product_id]
    );

    if (!products.length) {
      return res.status(404).json({
        success: false,
        message: "Product not found"
      });
    }

    const weights = JSON.parse(products[0].weights || "[]");

    const variant = weights.find(
      v => Number(v.weight_kg) === Number(weight_kg)
    );

    if (!variant) {
      return res.status(400).json({
        success: false,
        message: "Weight variant not found"
      });
    }

    if (!variant.in_stock || variant.quantity < quantity) {
      return res.status(400).json({
        success: false,
        message: "Insufficient stock"
      });
    }

    const price =
      variant.discount_price != null
        ? variant.discount_price
        : variant.price;

    if (price == null) {
      return res.status(400).json({
        success: false,
        message: "Price missing for variant"
      });
    }

    /* ---------- CART ---------- */
    const cart = await getOrCreateCart(userId);

    /* ---------- CHECK EXISTING ITEM ---------- */
    const [existing] = await db.execute(
      `
      SELECT id
      FROM cart_items
      WHERE cart_id = ? AND product_id = ? AND weight_kg = ?
      `,
      [cart.id, product_id, weight_kg]
    );

    if (existing.length > 0) {
      await db.execute(
        `
        UPDATE cart_items
        SET quantity = quantity + ?
        WHERE id = ?
        `,
        [quantity, existing[0].id]
      );
    } else {
      await db.execute(
        `
        INSERT INTO cart_items
        (cart_id, product_id, weight_kg, sku, quantity, price)
        VALUES (?, ?, ?, ?, ?, ?)
        `,
        [
          cart.id,
          product_id,
          weight_kg,
          variant.sku ?? null, // ✅ NULL allowed
          quantity,
          price
        ]
      );
    }

    res.json({
      success: true,
      message: "Product added to cart"
    });

  } catch (err) {
    logger.error("addToCart error", err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

/* =========================
   GET CART
========================= */
const getCart = async (req, res) => {
  try {
    const userId = req.user?.id;

    if (userId == null) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const [cart] = await db.execute(
      "SELECT id FROM carts WHERE user_id = ?",
      [userId]
    );

    if (!cart.length) {
      return res.json({
        success: true,
        cart: [],
        total: 0
      });
    }

    const [items] = await db.execute(
      `
      SELECT
        ci.id AS cart_item_id,
        ci.product_id,
        ci.weight_kg,
        ci.quantity,
        ci.price,
        p.name,
        p.images
      FROM cart_items ci
      JOIN products p ON p.id = ci.product_id
      WHERE ci.cart_id = ?
      `,
      [cart[0].id]
    );

    let total = 0;

    const cartItems = items.map(item => {
      const subtotal = item.price * item.quantity;
      total += subtotal;

      return {
        ...item,
        images: JSON.parse(item.images || "[]"),
        subtotal
      };
    });

    res.json({
      success: true,
      cart: cartItems,
      total
    });

  } catch (err) {
    logger.error("getCart error", err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};


/* =========================
   UPDATE CART ITEM
========================= */
const updateCartItem = async (req, res) => {
  try {
    const userId = req.user?.id;
    const { itemId } = req.params;
    const { quantity } = req.body;

    if (userId == null) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    if (itemId == null || Number(quantity) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid input"
      });
    }

    await db.execute(
      `
      UPDATE cart_items ci
      JOIN carts c ON c.id = ci.cart_id
      SET ci.quantity = ?
      WHERE ci.id = ? AND c.user_id = ?
      `,
      [quantity, itemId, userId]
    );

    res.json({
      success: true,
      message: "Cart item updated"
    });

  } catch (err) {
    logger.error("updateCartItem error", err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

/* =========================
   REMOVE FROM CART
========================= */
const removeFromCart = async (req, res) => {
  try {
    const userId = req.user?.id;
    const { itemId } = req.params;

    if (userId == null || itemId == null) {
      return res.status(400).json({
        success: false,
        message: "Invalid request"
      });
    }

    await db.execute(
      `
      DELETE ci
      FROM cart_items ci
      JOIN carts c ON c.id = ci.cart_id
      WHERE ci.id = ? AND c.user_id = ?
      `,
      [itemId, userId]
    );

    res.json({
      success: true,
      message: "Item removed from cart"
    });

  } catch (err) {
    logger.error("removeFromCart error", err);
    res.status(500).json({
      success: false,
      message: err.message
    });
  }
};

///add subscription cart


const addSubscriptionToCart = async (req, res) => {
  const userId = req.user?.id;

  if (!req.body) {
    return res.status(400).json({ message: "Request body missing" });
  }

  const {
    product_id,
    weight_grams,
    frequency,
    frequency_count,
    subscription_type,
    delivery_count
  } = req.body;

  if (
    !userId ||
    !product_id ||
    !weight_grams ||
    !frequency ||
    !frequency_count ||
    !subscription_type
  ) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    logger.info(`Add subscription to cart | user=${userId}`);

    /* 1️⃣ Validate subscription plan */
    const [plans] = await db.execute(
      `SELECT id
       FROM subscription_plans
       WHERE product_id=? AND weight_grams=? AND frequency=? AND frequency_count=?
       AND is_active=1 AND is_subscribable=1`,
      [product_id, weight_grams, frequency, frequency_count]
    );

    if (!plans.length) {
      return res.status(400).json({ message: "Plan not available" });
    }

    /* 2️⃣ Fetch product weights (for price + sku) */
    const [[product]] = await db.execute(
      "SELECT weights FROM products WHERE id=?",
      [product_id]
    );

    if (!product) {
      return res.status(400).json({ message: "Product not found" });
    }

    const weights = JSON.parse(product.weights || "[]");

    const variant = weights.find(
      v => Number(v.weight_grams) === Number(weight_grams)
    );

    if (!variant) {
      return res.status(400).json({ message: "Weight variant not found" });
    }

    if (!variant.in_stock) {
      return res.status(400).json({ message: "Variant out of stock" });
    }

    const price =
      variant.discount_price != null
        ? variant.discount_price
        : variant.price;

    /* 3️⃣ Get or create cart */
    const cart = await getOrCreateCart(userId);

    /* 4️⃣ Insert into cart_items WITH PRICE */
    await db.execute(
  `INSERT INTO cart_items
   (cart_id, product_id, weight_kg, sku, quantity, price,
    is_subscription, plan_id, subscription_type, delivery_count)
   VALUES (?,?,?,?,?,?,?,?,?,?)`,
  [
    cart.id,
    product_id,
    weight_grams / 1000,
    variant.sku ?? null,
    subscription_type === "PREPAID"
      ? Number(delivery_count || 1)
      : 1,
    price,
    1,
    plans[0].id,
    subscription_type,
    subscription_type === "PREPAID"
      ? Number(delivery_count)
      : null
  ]
);


    return res.json({
      success: true,
      message: "Subscription added to cart"
    });

  } catch (err) {
    logger.error("ADD SUBSCRIPTION CART ERROR ❌", err);
    return res.status(500).json({
      success: false,
      message: err.message
    });
  }
};



module.exports = {
  addToCart,
  getCart,
  updateCartItem,
  removeFromCart,
  addSubscriptionToCart
};