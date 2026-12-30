const express = require('express');
const rateLimit = require('express-rate-limit');
const adminController = require('../controllers/adminController');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const { validate, adminLoginSchema } = require('../middleware/validationMiddleware');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many login attempts. Please try again later.'
  }
});

router.post('/login', loginLimiter, validate(adminLoginSchema, 'body'), adminController.login);
router.get('/me', requireAdminAuth, adminController.getMe);

module.exports = router;
