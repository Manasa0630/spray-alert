const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const Admin = require('../models/Admin');

async function requireAdminAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Provide a Bearer token.'
      });
    }

    if (!env.JWT_SECRET) {
      return res.status(500).json({
        success: false,
        message: 'Server authentication configuration is incomplete.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET);
    } catch (_err) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authentication token.'
      });
    }

    const admin = await Admin.findById(decoded.sub).select('-passwordHash');
    if (!admin) {
      return res.status(401).json({
        success: false,
        message: 'Admin account no longer exists.'
      });
    }

    req.admin = admin;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireAdminAuth };
