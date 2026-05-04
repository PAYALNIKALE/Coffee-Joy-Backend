const db = require('../config/db.js');
const logger = require('../config/logger.js');

// ================= ADD REVIEW =================
const addReview = async (req, res) => {
  const userId = req.user.id;
  const { product_id, rating, comment } = req.body;

  try {
    logger.info(`User ${userId} is trying to add review for product ${product_id}`);

    const [order] = await db.execute(
      `SELECT o.id FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE o.user_id=? AND oi.product_id=? AND o.status='DELIVERED'`,
      [userId, product_id]
    );
 
    const isVerified = order.length > 0;

    await db.execute(
      `INSERT INTO reviews (user_id, product_id, rating, comment, is_verified)
       VALUES (?, ?, ?, ?, ?)`,
      [userId, product_id, rating, comment, isVerified]
    );

    logger.info(`User ${userId} added review for product ${product_id}, verified: ${isVerified}`);
    res.status(201).json({ message: "Review added" });
  } catch (err) {
    logger.error(`Error adding review by user ${userId}: ${err.message}`);
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Already reviewed" });
    }
    res.status(500).json({ message: "Server error" });
  }
};

// ================= UPDATE REVIEW =================
const updateReview = async (req, res) => {
  const userId = req.user.id;
  const { reviewId } = req.params;
  const { rating, comment } = req.body;

  try {
    logger.info(`User ${userId} is trying to update review ${reviewId}`);

    const [[review]] = await db.execute(
      "SELECT id FROM reviews WHERE id=? AND user_id=?",
      [reviewId, userId]
    );

    if (!review) {
      logger.warn(`User ${userId} attempted to update review ${reviewId} without permission`);
      return res.status(403).json({ message: "Not allowed" });
    }

    await db.execute(
      "UPDATE reviews SET rating=?, comment=? WHERE id=?",
      [rating, comment, reviewId]
    );

    logger.info(`User ${userId} updated review ${reviewId}`);
    res.json({ message: "Review updated" });
  } catch (err) {
    logger.error(`Error updating review ${reviewId} by user ${userId}: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= DELETE REVIEW =================
const deleteReview = async (req, res) => {
  const userId = req.user.id;
  const { reviewId } = req.params;

  try {
    logger.info(`User ${userId} is trying to delete review ${reviewId}`);

    const [[review]] = await db.execute(
      "SELECT id FROM reviews WHERE id=? AND user_id=?",
      [reviewId, userId]
    );

    if (!review) {
      logger.warn(`User ${userId} attempted to delete review ${reviewId} without permission`);
      return res.status(403).json({ message: "Not allowed" });
    }

    await db.execute("DELETE FROM reviews WHERE id=?", [reviewId]);

    logger.info(`User ${userId} deleted review ${reviewId}`);
    res.json({ message: "Review deleted" });
  } catch (err) {
    logger.error(`Error deleting review ${reviewId} by user ${userId}: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= MARK HELPFUL =================
const markHelpful = async (req, res) => {
  const userId = req.user.id;
  const { reviewId } = req.params;

  try {
    logger.info(`User ${userId} is marking review ${reviewId} as helpful`);

    await db.execute(
      "INSERT INTO review_helpful (review_id, user_id) VALUES (?, ?)",
      [reviewId, userId]
    );

    await db.execute(
      "UPDATE reviews SET helpful_count = helpful_count + 1 WHERE id=?",
      [reviewId]
    );

    logger.info(`Review ${reviewId} marked helpful by user ${userId}`);
    res.json({ message: "Marked helpful" });
  } catch (err) {
    logger.error(`Error marking review ${reviewId} helpful by user ${userId}: ${err.message}`);
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ message: "Already marked" });
    }
    res.status(500).json({ message: "Server error" });
  }
};

// ================= GET REVIEW SUMMARY =================
const getReviewSummary = async (req, res) => {
  const { productId } = req.params;

  try {
    logger.info(`Fetching review summary for product ${productId}`);

    const [[data]] = await db.execute(
      `SELECT COUNT(*) total_reviews,
              ROUND(AVG(rating),1) avg_rating
       FROM reviews WHERE product_id=?`,
      [productId]
    );

    res.json(data);
  } catch (err) {
    logger.error(`Error fetching review summary for product ${productId}: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

// ================= TOP RATED PRODUCTS =================
const getTopRatedProducts = async (req, res) => {
  try {
    logger.info("Fetching top rated products");

    const [products] = await db.execute(`
      SELECT 
        p.id, p.name, p.price,
        ROUND(AVG(r.rating),1) avg_rating,
        COUNT(r.id) total_reviews
      FROM products p
      JOIN reviews r ON p.id=r.product_id
      GROUP BY p.id
      HAVING total_reviews >= 3
      ORDER BY avg_rating DESC
      LIMIT 10
    `);

    res.json(products);
  } catch (err) {
    logger.error(`Error fetching top rated products: ${err.message}`);
    res.status(500).json({ message: "Server error" });
  }
};

module.exports = { addReview, updateReview, deleteReview, markHelpful, getReviewSummary, getTopRatedProducts };
