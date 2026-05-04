const db = require("../config/db.js");
const logger = require("../config/logger.js");

/* ================= CREATE COUPON ================= */
const createCoupon = async (req, res) => {
  try {
    const {
      coupon_code,
      coupon_type,          // DISCOUNT | GIFT
      discount_value,
      max_discount,
      min_cart_amount,
      apply_to,             // CART | CATEGORY
      category_id,          // category_level_1 value (e.g. "Coffee")
      valid_from,
      valid_till,
      custom_text,
      is_active
    } = req.body;

    await db.execute(
      `INSERT INTO coupons
      (coupon_code, coupon_type, discount_value, max_discount,
       min_cart_amount, apply_to, category_id,
       valid_from, valid_till, custom_text, is_active)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        coupon_code,
        coupon_type,
        discount_value,
        max_discount || null,
        min_cart_amount,
        apply_to,
        category_id || null,
        valid_from,
        valid_till,
        custom_text,
        is_active ? 1 : 0
      ]
    );

    logger.info(`Coupon created: ${coupon_code}`);
    res.json({ success: true, message: "Coupon created successfully" });

  } catch (err) {
    logger.error("Create coupon error", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ================= APPLY COUPON ================= */
const applyCoupon = async (req, res) => {
  try {
    const userId = req.user.id;
    const { coupon_code } = req.body;

    // ✅ CART ITEMS (price from cart_items, category from products)
    const [cartItems] = await db.execute(
      `SELECT
         ci.product_id,
         ci.quantity,
         ci.price,
         p.category_level_1
       FROM carts c
       JOIN cart_items ci ON ci.cart_id = c.id
       JOIN products p ON p.id = ci.product_id
       WHERE c.user_id = ?`,
      [userId]
    );

    if (!cartItems.length) {
      return res.status(400).json({ message: "Cart is empty" });
    }

    // ✅ CART TOTAL
    let cartAmount = 0;
    cartItems.forEach(i => {
      cartAmount += i.price * i.quantity;
    });

    // ✅ COUPON FETCH
    const [rows] = await db.execute(
      `SELECT * FROM coupons
       WHERE coupon_code = ?
       AND is_active = 1
       AND CURDATE() BETWEEN valid_from AND valid_till`,
      [coupon_code]
    );

    if (!rows.length) {
      return res.status(400).json({ message: "Invalid or expired coupon" });
    }

    const coupon = rows[0];

    // ✅ ALREADY USED CHECK
    const [used] = await db.execute(
      `SELECT id FROM coupon_usages WHERE user_id=? AND coupon_id=?`,
      [userId, coupon.id]
    );

    if (used.length) {
      return res.status(400).json({
        message: "You have already used this coupon"
      });
    }

    // ✅ MIN CART CHECK
    if (cartAmount < coupon.min_cart_amount) {
      return res.status(400).json({
        message: `Minimum ₹${coupon.min_cart_amount} required`
      });
    }

    // ✅ CATEGORY LEVEL-1 CHECK (FIXED)
    if (coupon.apply_to === "CATEGORY") {
      const validCategory = cartItems.some(
        item => item.category_level_1 === coupon.category_id
      );

      if (!validCategory) {
        return res.status(400).json({
          message: "Coupon not applicable for this category"
        });
      }
    }

    // ✅ DISCOUNT CALCULATION
    let discountAmount = 0;

    if (coupon.coupon_type === "DISCOUNT") {
      discountAmount = (cartAmount * coupon.discount_value) / 100;
      if (coupon.max_discount && discountAmount > coupon.max_discount) {
        discountAmount = coupon.max_discount;
      }
    }

    if (coupon.coupon_type === "GIFT") {
      discountAmount = coupon.discount_value;
    }

    if (discountAmount > cartAmount) discountAmount = cartAmount;

    res.json({
      success: true,
      cartAmount,
      discountAmount,
      finalAmount: cartAmount - discountAmount,
      message: coupon.custom_text
    });

  } catch (err) {
    logger.error("Apply coupon error", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ================= GET ALL COUPONS ================= */
const getCoupons = async (req, res) => {
  try {
    const [rows] = await db.execute("SELECT * FROM coupons");
    res.json({ success: true, coupons: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ================= GET COUPON BY ID ================= */
const getCouponById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await db.execute(
      "SELECT * FROM coupons WHERE id=?",
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    res.json({ success: true, coupon: rows[0] });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ================= UPDATE COUPON ================= */
const updateCoupon = async (req, res) => {
  try {
    const { id } = req.params;

    const fields = [];
    const values = [];

    for (const key in req.body) {
      fields.push(`${key}=?`);
      values.push(req.body[key]);
    }

    if (!fields.length) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    values.push(id);

    const sql = `UPDATE coupons SET ${fields.join(", ")} WHERE id=?`;
    const [result] = await db.execute(sql, values);

    if (!result.affectedRows) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    res.json({ success: true, message: "Coupon updated successfully" });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

/* ================= DELETE COUPON ================= */
const deleteCoupon = async (req, res) => {
  try {
    const { id } = req.params;

    const [result] = await db.execute(
      "DELETE FROM coupons WHERE id=?",
      [id]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ message: "Coupon not found" });
    }

    res.json({ success: true, message: "Coupon deleted successfully" });

  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  createCoupon,
  applyCoupon,
  getCoupons,
  getCouponById,
  updateCoupon,
  deleteCoupon
};
