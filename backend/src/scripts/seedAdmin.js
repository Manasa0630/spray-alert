/**
 * Idempotent seed script that creates (or updates name/password for) the first
 * admin user from ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD environment variables.
 *
 * Usage: npm run seed:admin
 */

const { env, validateEnv } = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const Admin = require('../models/Admin');
const logger = require('../utils/logger');

async function seedAdmin() {
  validateEnv(['MONGODB_URI', 'ADMIN_NAME', 'ADMIN_EMAIL', 'ADMIN_PASSWORD']);

  if (env.ADMIN_PASSWORD.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }

  await connectDB(env.MONGODB_URI);

  try {
    const email = env.ADMIN_EMAIL.toLowerCase().trim();
    const existing = await Admin.findOne({ email });
    const passwordHash = await Admin.hashPassword(env.ADMIN_PASSWORD);

    if (existing) {
      logger.info('Admin already exists; updating name and password from env', { email });
      existing.name = env.ADMIN_NAME.trim();
      existing.passwordHash = passwordHash;
      await existing.save();
      console.log(`Updated existing admin account: ${email}`);
    } else {
      await Admin.create({
        name: env.ADMIN_NAME.trim(),
        email,
        passwordHash,
        role: 'ADMIN'
      });
      logger.info('Initial admin account created', { email });
      console.log(`Created initial admin account: ${email}`);
    }
  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  seedAdmin().catch((err) => {
    logger.error('Failed to seed admin', { error: err.message });
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { seedAdmin };
