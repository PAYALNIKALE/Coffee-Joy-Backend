const express =require("express");
const {authMiddleware} = require('../middleware/userAuth.middleware.js');

const {addReview, updateReview, deleteReview, getTopRatedProducts, getReviewSummary, markHelpful} = require('../controllers/review.controller.js');

const router = express.Router();

router.get("/top-rated", getTopRatedProducts);
router.get("/summary/:productId", getReviewSummary);

router.post("/add-review", authMiddleware, addReview);
router.put("/:reviewId", authMiddleware, updateReview);
router.delete("/:reviewId", authMiddleware, deleteReview);
router.post("/:reviewId/helpful", authMiddleware, markHelpful);


module.exports = router;
