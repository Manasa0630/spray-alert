const { Worker } = require('bullmq');
const { createRedisConnection } = require('../config/redis');
const {
  WEATHER_QUEUE_NAME,
  getWeatherQueue,
  getSchedulerIntervalMs
} = require('../queues/alertQueue');
const { runWeatherCheckJob } = require('./weatherCheckJob');
const logger = require('../utils/logger');

const WEATHER_SCHEDULER_ID = 'periodic-weather-check';

/**
 * Uses BullMQ Job Schedulers (upsertJobScheduler) instead of node-cron
 * for distributed, Redis-backed periodic weather checks.
 */
async function registerWeatherCheckScheduler() {
  const weatherQueue = getWeatherQueue();
  const intervalMs = getSchedulerIntervalMs();

  await weatherQueue.upsertJobScheduler(
    WEATHER_SCHEDULER_ID,
    { every: intervalMs },
    {
      name: 'weather-check',
      data: { trigger: 'scheduled' }
    }
  );

  logger.info('Registered BullMQ weather-check job scheduler', {
    schedulerId: WEATHER_SCHEDULER_ID,
    intervalMs
  });
}

function startWeatherCheckWorker({ cacheClient = null } = {}) {
  const connection = createRedisConnection('weather-worker', { forBullMQ: true });

  const worker = new Worker(
    WEATHER_QUEUE_NAME,
    async (job) => {
      logger.info('Executing weather-check job', { jobId: job.id, trigger: job.data.trigger });
      return runWeatherCheckJob({ cacheClient });
    },
    {
      connection,
      concurrency: 1 // Prevent overlapping scheduled runs
    }
  );

  worker.on('completed', (job, result) => {
    logger.info('Weather-check job completed', { jobId: job.id, summary: result });
  });

  worker.on('failed', (job, err) => {
    logger.error('Weather-check job failed', {
      jobId: job ? job.id : null,
      error: err.message
    });
  });

  worker.on('error', (err) => {
    logger.error('Weather-check worker error', { error: err.message });
  });

  return { worker, connection };
}

module.exports = {
  WEATHER_SCHEDULER_ID,
  registerWeatherCheckScheduler,
  startWeatherCheckWorker
};
