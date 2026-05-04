require("dotenv/config");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../config/db.js");
const { generateOtp } = require("../config/generateOtp.js");
const { sendMail } = require("../helpers/sendMail.js");
const logger = require("../config/logger.js");

/* ================= REGISTER ================= */
const register = async (req, res) => {
  const { name, email, password } = req.body;

  try {
    const [existing] = await db.execute(
      "SELECT id FROM users WHERE email=?",
      [email]
    );

    if (existing.length > 0) {
      return res.status(400).json({
        success: false,
        message: "User already exists",
      });
    }

    await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

    const otp = generateOtp().toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const hashedPassword = await bcrypt.hash(password, 10);

    await db.execute(
      `INSERT INTO email_otps (email,name,password,otp,expires_at)
       VALUES (?,?,?,?,?)`,
      [email, name, hashedPassword, otp, expiresAt]
    );

    await sendMail(email, otp, "Verify Email", `Your OTP is ${otp}`);

    return res.json({
      success: true,
      message: "OTP sent to email",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= VERIFY REGISTER OTP ================= */
const verifyOtp = async (req, res) => {
  const { email, otp } = req.body;

  try {
    const [[otpData]] = await db.execute(
      `SELECT * FROM email_otps 
       WHERE email=? AND otp=? AND expires_at > NOW()`,
      [email, otp]
    );

    if (!otpData) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP",
      });
    }

    await db.execute(
      `INSERT INTO users (name,email,password,role,is_verified)
       VALUES (?,?,?,?,1)`,
      [otpData.name, otpData.email, otpData.password, "user"]
    );

    await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

    return res.json({
      success: true,
      message: "Registration completed",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= RESEND REGISTER OTP ================= */
const resendOtp = async (req, res) => {
  const { email } = req.body;

  try {
    const [[otpData]] = await db.execute(
      "SELECT id FROM email_otps WHERE email=?",
      [email]
    );

    if (!otpData) {
      return res.status(400).json({
        success: false,
        message: "Please register again",
      });
    }

    const otp = generateOtp().toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await db.execute(
      "UPDATE email_otps SET otp=?, expires_at=? WHERE email=?",
      [otp, expiresAt, email]
    );

    await sendMail(email, otp, "Resend OTP", `Your OTP is ${otp}`);

    return res.json({
      success: true,
      message: "OTP resent",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= LOGIN ================= */
const login = async (req, res) => {
  const { email, password } = req.body;

  try {
    const [[user]] = await db.execute(
      "SELECT * FROM users WHERE email=?",
      [email]
    );

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (!user.is_verified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email first",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    /* ===== SELLER → OTP REQUIRED ===== */
    if (user.role === "seller") {
      await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

      const otp = generateOtp().toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

      await db.execute(
        "INSERT INTO email_otps (email, otp, expires_at) VALUES (?,?,?)",
        [email, otp, expiresAt]
      );

      await sendMail(
        email,
        otp,
        "Seller Login OTP",
        `Your seller login OTP is ${otp}`
      );

      return res.json({
        success: true,
        otpRequired: true,
        message: "OTP sent to seller email",
      });
    }

    /* ===== NORMAL USER LOGIN ===== */
    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      message: "Login successful",
      user: {
        id: user.id,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ========== VERIFY SELLER LOGIN OTP ========== */
const verifySellerLoginOtp = async (req, res) => {
  const { email, otp } = req.body;

  try {
    const [[otpData]] = await db.execute(
      `SELECT * FROM email_otps 
       WHERE email=? AND otp=? AND expires_at > NOW()`,
      [email, otp]
    );

    if (!otpData) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP",
      });
    }

    const [[user]] = await db.execute(
      "SELECT id,name,role FROM users WHERE email=?",
      [email]
    );

    if (!user || user.role !== "seller") {
      return res.status(403).json({
        success: false,
        message: "Unauthorized",
      });
    }

    await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: true,
      sameSite: "none",
      maxAge: 24 * 60 * 60 * 1000,
    });

    return res.json({
      success: true,
      message: "Seller login successful",
      user,
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ========== RESEND SELLER LOGIN OTP ========== */
const resendSellerLoginOtp = async (req, res) => {
  const { email } = req.body;

  try {
    const [[user]] = await db.execute(
      "SELECT role FROM users WHERE email=?",
      [email]
    );

    if (!user || user.role !== "seller") {
      return res.status(403).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const otp = generateOtp().toString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await db.execute(
      "UPDATE email_otps SET otp=?, expires_at=? WHERE email=?",
      [otp, expiresAt, email]
    );

    await sendMail(
      email,
      otp,
      "Seller Login OTP (Resent)",
      `Your seller login OTP is ${otp}`
    );

    return res.json({
      success: true,
      message: "OTP resent",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= FORGOT PASSWORD ================= */
const forgotPassword = async (req, res) => {
  const { email } = req.body;

  try {
    const [[user]] = await db.execute(
      "SELECT id FROM users WHERE email=?",
      [email]
    );

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "User not found",
      });
    }

    await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

    const otp = generateOtp().toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.execute(
      "INSERT INTO email_otps (email, otp, expires_at) VALUES (?,?,?)",
      [email, otp, expiresAt]
    );

    await sendMail(
      email,
      otp,
      "Reset Password",
      `Your password reset OTP is ${otp}`
    );

    return res.json({
      success: true,
      message: "OTP sent to email",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= RESET PASSWORD ================= */
const resetPassword = async (req, res) => {
  const { email, otp, newPassword } = req.body;

  try {
    const [[otpData]] = await db.execute(
      `SELECT * FROM email_otps 
       WHERE email=? AND otp=? AND expires_at > NOW()`,
      [email, otp]
    );

    if (!otpData) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired OTP",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await db.execute(
      "UPDATE users SET password=? WHERE email=?",
      [hashedPassword, email]
    );

    await db.execute("DELETE FROM email_otps WHERE email=?", [email]);

    return res.json({
      success: true,
      message: "Password reset successful",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= CHANGE PASSWORD ================= */
const changePassword = async (req, res) => {
  const userId = req.user.id;
  const { currentPassword, newPassword } = req.body;

  try {
    const [[user]] = await db.execute(
      "SELECT password FROM users WHERE id=?",
      [userId]
    );

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Current password incorrect",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await db.execute(
      "UPDATE users SET password=? WHERE id=?",
      [hashedPassword, userId]
    );

    return res.json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({ message: "Server error" });
  }
};

/* ================= LOGOUT ================= */
const logout = async (req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    sameSite: "none",
    secure: true,
  });

  return res.json({
    success: true,
    message: "Logout successful",
  });
};

/* ================= GET ALL USERS (ADMIN) ================= */
const getAllUsers = async (req, res) => {
  try {
    if (req.user.role !== "seller") {
      return res.status(403).json({
        success: false,
        message: "Access denied",
      });
    }

    const [rows] = await db.execute(`
      SELECT 
        u.id AS user_id,
        u.name,
        u.email,
        u.created_at,

        -- 📦 ORDER
        o.id AS order_id,
        o.total_amount,
        o.final_amount,
        o.status,
        o.coupon_code,

        -- 📍 ORDER ADDRESS (IMPORTANT FIX)
        oa.full_name,
        oa.phone,
        oa.address_line1,
        oa.city,
        oa.state,
        oa.postal_code,

        -- 🛒 ITEMS
        oi.quantity,
        oi.price,
        oi.weight_kg,

        p.name AS product_name,
        p.images,
        p.is_subscribable

      FROM users u

      LEFT JOIN orders o 
        ON o.user_id = u.id

      LEFT JOIN order_addresses oa 
        ON oa.order_id = o.id

      LEFT JOIN order_items oi 
        ON oi.order_id = o.id

      LEFT JOIN products p 
        ON p.id = oi.product_id

      WHERE u.role = 'user'

      ORDER BY u.created_at DESC
    `);

    // 🔥 GROUPING
    const usersMap = {};

    rows.forEach(row => {
      if (!usersMap[row.user_id]) {
        usersMap[row.user_id] = {
          id: row.user_id,
          name: row.name,
          email: row.email,
          created_at: row.created_at,

          total_orders: 0,
          total_spent: 0,

          orders: []
        };
      }

      const user = usersMap[row.user_id];

      // 👉 ORDER EXIST
      if (row.order_id) {
        let order = user.orders.find(o => o.order_id === row.order_id);

        if (!order) {
          order = {
            order_id: row.order_id,
            status: row.status,
            total: row.total_amount,
            final: row.final_amount,

            coupon: row.coupon_code
              ? { code: row.coupon_code }
              : null,

            address: {
              name: row.full_name,
              phone: row.phone,
              line1: row.address_line1,
              city: row.city,
              state: row.state,
              pincode: row.postal_code
            },

            items: []
          };

          user.orders.push(order);
          user.total_orders += 1;
          user.total_spent += Number(row.final_amount || 0);
        }

        // 👉 ITEMS
        if (row.product_name) {
          order.items.push({
            name: row.product_name,
            image: row.images,
            quantity: row.quantity,
            price: row.price,
            weight: row.weight_kg,
            is_subscription: row.is_subscription === 1
          });
        }
      }
    });

    const finalUsers = Object.values(usersMap);

    res.json({
      success: true,
      customers: finalUsers
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "Server error"
    });
  }
};
/* ================= GET LOGGED IN USER ================= */
const getMe = async (req, res) => {
  try {
    const userId = req.user.id; // set by authMiddleware

    const [[user]] = await db.execute(
      "SELECT id, name, email, role FROM users WHERE id=?",
      [userId]
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not found",
      });
    }

    return res.json({
      success: true,
      user,
    });
  } catch (error) {
    logger.error(error.message);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/* ================= GET USER ORDERS (ADMIN) ================= */
const getUserOrders = async (req, res) => {
  const { id } = req.params;

  try {
    // check seller/admin
    if (req.user.role !== "seller") {
      return res.status(403).json({
        success: false,
        message: "Access denied",
      });
    }

    const [orders] = await db.execute(`
      SELECT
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

      WHERE o.user_id = ?

      ORDER BY o.created_at DESC
    `, [id]);

    return res.json({
      success: true,
      orders,
    });

  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

/* ================= EXPORT ================= */
module.exports = {
  register,
  verifyOtp,
  resendOtp,
  login,
  verifySellerLoginOtp,
  resendSellerLoginOtp,
  forgotPassword,
  resetPassword,
  changePassword,
  logout,
  getAllUsers,
	getMe,
  getUserOrders,
};
