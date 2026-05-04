require("dotenv").config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const cron = require('node-cron');
require('./cron/autopay.cron.js');
require('./cron/prepaid.cron.js');
require('./cron/paymentRetry.cron.js');
const db = require('./config/db.js');
const logger = require('./config/logger.js');
const { connectCloudinary } = require('./config/cloudinary.js');
const passport = require('./config/passport.js');

const userAuth = require('./routes/userAuth.route.js');
const productRouter = require('./routes/product.route.js');
const cartRouter = require('./routes/cart.route.js');
const shippingAdd = require('./routes/shippingAddress.routes.js');
const order = require('./routes/order.route.js');
const reviews = require('./routes/review.route.js');
const coupon = require('./routes/coupon.route.js');
const checkoutRoutes = require("./routes/checkout.routes.js");


const paymentRoutes =require ("./routes/payment.routes.js");

const shiprocketRoutes = require("./routes/shiprocket.routes.js");


const app = express();
const PORT = process.env.PORT || 5000;

/* ======================
   CORS (VERY IMPORTANT)
====================== */
app.use(
  cors({
    origin: "http://localhost:5500", // use ONLY localhost
    credentials: true,               // ✅ MUST be true
    methods: ["GET", "POST", "PUT","PATCH", "DELETE"],
  })
);


/* ======================
   BODY & COOKIE PARSERS
====================== */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(passport.initialize());

/* ======================
   DATABASE
====================== */
const dbConnection = async () => {
  try {
    await db.query("SELECT 1");
    logger.info("Database connected");
  } catch (error) {
    logger.error("Database connection failed");
  }
};
dbConnection();

/* ======================
   CLOUDINARY
====================== */
connectCloudinary();

/* ======================
   ROUTES
====================== */
app.get("/", (req, res) => {
  res.send("API is running...");
});

app.use("/api/auth", userAuth);
app.use("/api/products", productRouter);
app.use("/api/cart", cartRouter);
app.use("/api/shipping-address", shippingAdd);

app.use("/api/checkout", checkoutRoutes);
app.use("/api/orders", order);
app.use("/api/payment", paymentRoutes);
app.get("/payment-success", (req, res) => {
  res.send("✅ Payment Successful");
});

app.get("/payment-failed", (req, res) => {
  res.send("❌ Payment Failed");
});
app.use("/api/review", reviews);

app.use("/api/coupon", coupon);

app.use("/api/subscription", require("./routes/subscription.route.js"));


app.use("/api/shiprocket", shiprocketRoutes);

//invoice route
app.use("/api/invoice", require("./routes/invoice.routes"));

/* ======================
   SERVER
====================== */
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

module.exports = app;
