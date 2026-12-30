const IORedis = require('ioredis');
const { env } = require('./env');
const logger = require('../utils/logger');

function getRedisOptions({ forBullMQ = true } = {}) {
  const options = {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    enableReadyCheck: !forBullMQ,
    maxRetriesPerRequest: forBullMQ ? null : 2,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    }
  };
  return options;
}

function createRedisConnection(name = 'default', { forBullMQ = true } = {}) {
  const client = new IORedis(getRedisOptions({ forBullMQ }));

  client.on('connect', () => {
    logger.info('Redis connected', { connection: name });
  });

  client.on('error', (err) => {
    logger.error('Redis error', { connection: name, error: err.message });
  });

  return client;
}

module.exports = {
  getRedisOptions,
  createRedisConnection
};
