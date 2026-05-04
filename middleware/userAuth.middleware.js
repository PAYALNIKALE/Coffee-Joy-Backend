const jwt = require("jsonwebtoken");
const logger = require("../config/logger.js");

const authMiddleware = (req, res, next) => {
  try {
    // 1️⃣ Read token from cookie
    const token = req.cookies?.token;

    if (!token) {
      logger.warn("Auth failed: No token provided", {
        ip: req.ip,
        path: req.originalUrl,
      });
      return res.status(401).json({
        success: false,
        message: "No token provided",
      });
    }

    // 2️⃣ Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // 3️⃣ Backward + forward compatible user id
    const userId = decoded.id || decoded.userId;

    if (!userId) {
      logger.error("Auth failed: Token missing user id", {
        decoded,
        path: req.originalUrl,
      });
      return res.status(401).json({
        success: false,
        message: "Invalid token payload",
      });
    }

    // 4️⃣ Attach user to request
    req.user = {
      id: userId,
      role: decoded.role || "user",
    };

    logger.info("Auth success", {
      userId: req.user.id,
      role: req.user.role,
      path: req.originalUrl,
    });

    next();
  } catch (error) {
    logger.error("Auth failed: Invalid or expired token", {
      error: error.message,
      ip: req.ip,
      path: req.originalUrl,
    });

    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

module.exports = { authMiddleware };