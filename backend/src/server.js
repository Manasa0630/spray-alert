const { env, validateEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createApp } = require('./app');
const { startTelegramBot, stopTelegramBot } = require('./bot/telegramBot');
const { closeQueues } = require('./queues/alertQueue');
const logger = require('./utils/logger');

let server = null;

async function startServer() {
  validateEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.MONGODB_URI);

  const app = createApp();
  startTelegramBot();

  server = app.listen(env.PORT, () => {
    logger.info('Spray Alert API server running', {
      port: env.PORT,
      env: env.NODE_ENV
    });
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down API server', { signal });
    try {
      await stopTelegramBot();
      await closeQueues();
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error('Error during API shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  startServer().catch((err) => {
    logger.error('Failed to start API server', { error: err.message });
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { startServer };
