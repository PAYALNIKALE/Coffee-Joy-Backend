const { check } = require('express-validator');

const signupValidation = [
    check('name', 'Name is required').notEmpty(),
    check('email', 'Please enter valid email').isEmail().normalizeEmail({ gmail_remove_dots: true }),
    check('password', 'Password is required minimum length is 6').isLength({ min: 6 })
];

module.exports = { signupValidation };