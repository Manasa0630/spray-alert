const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const { env } = require('../config/env');

async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.toLowerCase().trim();

    const admin = await Admin.findOne({ email: normalizedEmail });
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const match = await admin.comparePassword(password);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    if (!env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'JWT_SECRET is not configured on the server.'
      });
    }

    admin.lastLoginAt = new Date();
    await admin.save();

    const token = jwt.sign(
      { sub: String(admin._id), role: admin.role, email: admin.email },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN }
    );

    return res.json({
      success: true,
      data: {
        token,
        admin: admin.toJSON()
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function getMe(req, res) {
  return res.json({
    success: true,
    data: req.admin
  });
}

module.exports = {
  login,
  getMe
};
