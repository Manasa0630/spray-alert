const http = require('http');
const { env, validateEnv } = require('./config/env');
const { connectDB, disconnectDB, getDBStatus } = require('./config/db');
const { createRedisConnection } = require('./config/redis');
const { startAlertWorker } = require('./queues/alertWorker');
const {
  registerWeatherCheckScheduler,
  startWeatherCheckWorker
} = require('./jobs/scheduler');
const { closeQueues } = require('./queues/alertQueue');
const logger = require('./utils/logger');

let healthServer = null;

function startWorkerHealthServer({ redisCache }) {
  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/api/health') {
      const dbStatus = getDBStatus();
      const redisStatus = redisCache ? redisCache.status : 'unknown';
      const healthy = dbStatus === 'connected' && redisStatus === 'ready';
      res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: healthy,
          service: 'spray-alert-worker',
          status: healthy ? 'ok' : 'degraded',
          db: dbStatus,
          redis: redisStatus,
          timestamp: new Date().toISOString()
        })
      );
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, message: 'Not found' }));
  });

  server.listen(env.WORKER_HEALTH_PORT, () => {
    logger.info('Worker health server listening', { port: env.WORKER_HEALTH_PORT });
  });
  return server;
}

async function startWorkerProcess() {
  validateEnv(['MONGODB_URI']);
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
  healthServer = startWorkerHealthServer({ redisCache });

  logger.info('Spray Alert worker process started', {
    schedulerEnabled: true,
    alertDeliveryEnabled: Boolean(alertWorkerHandle)
  });

  const shutdown = async (signal) => {
    logger.info('Shutting down worker process', { signal });
    try {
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
      if (healthServer) {
        await new Promise((resolve) => healthServer.close(resolve));
      }
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error('Error during worker shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

if (require.main === module) {
  startWorkerProcess().catch((err) => {
    logger.error('Failed to start worker process', { error: err.message });
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { startWorkerProcess };
