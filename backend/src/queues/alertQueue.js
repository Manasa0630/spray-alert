const { Queue } = require('bullmq');
const { createRedisConnection } = require('../config/redis');
const { env } = require('../config/env');
const logger = require('../utils/logger');

const ALERT_QUEUE_NAME = 'spray-alert-delivery';
const WEATHER_QUEUE_NAME = 'spray-alert-weather-check';

let alertQueue = null;
let weatherQueue = null;
let queueRedis = null;

function getQueueRedis() {
  if (!queueRedis) {
    queueRedis = createRedisConnection('bullmq-queues', { forBullMQ: true });
  }
  return queueRedis;
}

function getAlertQueue() {
  if (!alertQueue) {
    alertQueue = new Queue(ALERT_QUEUE_NAME, {
      connection: getQueueRedis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 30000 // 30s -> 60s -> 120s
        },
        removeOnComplete: 500,
        removeOnFail: 1000
      }
    });
  }
  return alertQueue;
}

function getWeatherQueue() {
  if (!weatherQueue) {
    weatherQueue = new Queue(WEATHER_QUEUE_NAME, {
      connection: getQueueRedis(),
      defaultJobOptions: {
        attempts: 2,
        backoff: {
          type: 'exponential',
          delay: 60000
        },
        removeOnComplete: 100,
        removeOnFail: 200
      }
    });
  }
  return weatherQueue;
}

async function enqueueAlertDelivery(alertId, { manualRetry = false } = {}) {
  const queue = getAlertQueue();
  const jobId = manualRetry
    ? `alert-${String(alertId)}-retry-${Date.now()}`
    : `alert-${String(alertId)}`;

  const job = await queue.add(
    'deliver-alert',
    {
      alertId: String(alertId),
      manualRetry
    },
    {
      jobId
    }
  );

  logger.info('Enqueued alert delivery job', {
    jobId: job.id,
    alertId: String(alertId),
    manualRetry
  });
  return job;
}

async function closeQueues() {
  const tasks = [];
  if (alertQueue) {
    tasks.push(alertQueue.close());
    alertQueue = null;
  }
  if (weatherQueue) {
    tasks.push(weatherQueue.close());
    weatherQueue = null;
  }
  await Promise.all(tasks);
  if (queueRedis) {
    await queueRedis.quit();
    queueRedis = null;
  }
  logger.info('BullMQ queues closed gracefully');
}

function getSchedulerIntervalMs() {
  return Math.max(1, env.WEATHER_CHECK_INTERVAL_MINUTES) * 60 * 1000;
}

module.exports = {
  ALERT_QUEUE_NAME,
  WEATHER_QUEUE_NAME,
  getAlertQueue,
  getWeatherQueue,
  enqueueAlertDelivery,
  closeQueues,
  getSchedulerIntervalMs
};
