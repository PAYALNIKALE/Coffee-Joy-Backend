const router = require("express").Router();
const {authMiddleware} = require("../middleware/userAuth.middleware.js");
const {sellerAuthMiddleware} = require("../middleware/sellerAuth.middleware.js");
const ctrl = require("../controllers/subscription.controller.js");


//-------------------user---------------------------------//
router.get("/products", ctrl.getSubscribableProducts);
router.post("/preview", authMiddleware, ctrl.previewSubscription);
router.post("/subscribe", authMiddleware, ctrl.createSubscription);
router.put("/status/:id", authMiddleware, ctrl.updateUserSubscriptionStatus);
router.get("/my", authMiddleware, ctrl.getMySubscriptions);
router.get("/plans", ctrl.getActivePlans);
router.get("/plans/:id", ctrl.getPlanById);




//--------------------------ADMIN----------------------//
router.post("/plan", sellerAuthMiddleware, ctrl.createPlan);
router.put("/plan/:id", sellerAuthMiddleware, ctrl.updatePlan);
router.get("/plan", sellerAuthMiddleware, ctrl.getPlans);
router.delete("/plan/:id", sellerAuthMiddleware, ctrl.deletePlan);
router.get("/seller/subscriptions", sellerAuthMiddleware, ctrl.getSellerSubscriptions);

module.exports = router;
