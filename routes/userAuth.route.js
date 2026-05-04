const express = require('express');
const jwt = require('jsonwebtoken');

const {
  register,
  verifyOtp,
  resendOtp,
  login,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  verifySellerLoginOtp,
  resendSellerLoginOtp,
  getAllUsers,
	getMe,
  getUserOrders,
} = require('../controllers/userAuth.controller.js');

const { signupValidation } = require('../helpers/signupValidation.js');
const { authMiddleware } = require('../middleware/userAuth.middleware.js');
const passport = require('passport');
const { sellerAuthMiddleware } = require('../middleware/sellerAuth.middleware.js');
const router = express.Router();

/* REGISTER */
router.post('/register', signupValidation, register);
router.post('/verify-otp', verifyOtp);
router.post('/resend-otp', resendOtp);

/* LOGIN */
router.post('/login', login);
router.post('/seller/login/verify-otp', verifySellerLoginOtp);
router.post('/seller/login/resend-otp', resendSellerLoginOtp);

/* PASSWORD */
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/change-password', authMiddleware, changePassword);

//get users orders
router.get("/users/:id/orders", sellerAuthMiddleware, getUserOrders);

//Get all users
router.get('/allusers', authMiddleware, getAllUsers);
router.get('/me', authMiddleware, getMe);

/* LOGOUT */
router.delete('/logout', authMiddleware, logout);

/* ================= GOOGLE LOGIN ================= */

router.get(
  '/google',
  passport.authenticate('google', {
    scope: ['profile', 'email'],
    session: false,
  })
);

router.get(
  '/google/callback',
  passport.authenticate('google', {
    session: false,
    failureRedirect: '/login',
  }),
  (req, res) => {
    const user = req.user;

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '1d' }
    );

     res.cookie('token', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: 24 * 60 * 60 * 1000,
    });

    return res.redirect(
      `${process.env.FRONTEND_URL}`
    );
  }
);


module.exports = router;
