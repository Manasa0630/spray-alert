/**
 * Combined single-process entrypoint for single-container free-tier hosts
 * (e.g., Render Free Web Service, which does not include a free background worker).
 *
 * Keeps src/server.js and src/worker.js completely separate for local development
 * and multi-service production deployments.
 *
 * Usage: npm run start:combined
 */

const { env, validateEnv } = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const { createRedisConnection } = require('./config/redis');
const { createApp } = require('./app');
const { startTelegramBot, stopTelegramBot } = require('./bot/telegramBot');
const { startAlertWorker } = require('./queues/alertWorker');
const {
  registerWeatherCheckScheduler,
  startWeatherCheckWorker
} = require('./jobs/scheduler');
const { closeQueues } = require('./queues/alertQueue');
const logger = require('./utils/logger');

let server = null;

async function startCombined() {
  validateEnv(['MONGODB_URI', 'JWT_SECRET']);
  await connectDB(env.MONGODB_URI);

  const redisCache = createRedisConnection('weather-cache', { forBullMQ: false });
  await registerWeatherCheckScheduler();

  const weatherWorkerHandle = startWeatherCheckWorker({ cacheClient: redisCache });
  let alertWorkerHandle = null;
  if (env.TELEGRAM_BOT_TOKEN) {
    alertWorkerHandle = startAlertWorker();
  } else {
    logger.warn('TELEGRAM_BOT_TOKEN not set; alert delivery worker is disabled');
  }

  const app = createApp();
  startTelegramBot();

  server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('Spray Alert combined API + worker server running', {
      port: env.PORT,
      env: env.NODE_ENV,
      schedulerEnabled: true,
      alertDeliveryEnabled: Boolean(alertWorkerHandle)
    });
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down combined server', { signal });
    try {
      await stopTelegramBot();
      await weatherWorkerHandle.worker.close();
      if (alertWorkerHandle) {
        await alertWorkerHandle.worker.close();
      }
      await weatherWorkerHandle.connection.quit();
      if (alertWorkerHandle) {
        await alertWorkerHandle.connection.quit();
      }
      await closeQueues();
      await redisCache.quit();
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error('Error during combined shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  startCombined().catch((err) => {
    logger.error('Failed to start combined server', { error: err.message });
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { startCombined };
