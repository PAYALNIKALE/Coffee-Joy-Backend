const jwt = require('jsonwebtoken');
const logger = require('../config/logger.js');

const sellerAuthMiddleware = (req, res, next) => {
  try {
    // ✅ Use SAME token
    const token = req.cookies.token;

    if (!token) {
      logger.warn("Seller auth failed: No token provided", {
        ip: req.ip,
        path: req.originalUrl,
      });

      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    // ✅ Verify JWT
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // ✅ Seller role check
    if (decoded.role !== "seller") {
      logger.warn("Seller auth failed: Not a seller", {
        userId: decoded.userId,
        role: decoded.role,
        path: req.originalUrl,
      });

      return res.status(403).json({
        success: false,
        message: "Seller access only",
      });
    }

    // ✅ Attach user
    req.user = {
      userId: decoded.userId,
      role: decoded.role,
    };

    logger.info("Seller auth success", {
      userId: decoded.userId,
      path: req.originalUrl,
    });

    next();

  } catch (error) {
    logger.error("Seller auth failed", {
      error: error.message,
      ip: req.ip,
      path: req.originalUrl,
    });

    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token',
    });
  }
};

module.exports = { sellerAuthMiddleware };
