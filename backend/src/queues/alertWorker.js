const { Worker } = require('bullmq');
const { createRedisConnection } = require('../config/redis');
const { ALERT_QUEUE_NAME } = require('./alertQueue');
const { createTelegramBotClient } = require('../bot/telegramBot');
const { TelegramProvider } = require('../notifications/telegramProvider');
const { createNotificationService } = require('../services/notificationService');
const { env } = require('../config/env');
const logger = require('../utils/logger');

function startAlertWorker({ provider = null, concurrency = 5 } = {}) {
  const activeProvider =
    provider ||
    new TelegramProvider(createTelegramBotClient(env.TELEGRAM_BOT_TOKEN, { polling: false }));

  const notificationService = createNotificationService({ provider: activeProvider });
  const connection = createRedisConnection('alert-worker', { forBullMQ: true });

  const worker = new Worker(
    ALERT_QUEUE_NAME,
    async (job) => {
      const { alertId } = job.data;
      logger.info('Processing alert delivery job', {
        jobId: job.id,
        alertId,
        attempt: job.attemptsMade + 1
      });
      return notificationService.deliverAlert(alertId);
    },
    {
      connection,
      concurrency
    }
  );

  worker.on('completed', (job, result) => {
    logger.info('Alert delivery job completed', {
      jobId: job.id,
      status: result && result.status
    });
  });

  worker.on('failed', (job, err) => {
    logger.error('Alert delivery job failed', {
      jobId: job ? job.id : null,
      attemptsMade: job ? job.attemptsMade : null,
      error: err.message
    });
  });

  worker.on('error', (err) => {
    logger.error('Alert worker error', { error: err.message });
  });

  return { worker, connection };
}

module.exports = { startAlertWorker };
