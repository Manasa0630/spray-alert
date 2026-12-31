const IORedis = require('ioredis');
const { env } = require('./env');
const logger = require('../utils/logger');

function getRedisOptions({ forBullMQ = true } = {}) {
  const baseOptions = {
    enableReadyCheck: !forBullMQ,
    maxRetriesPerRequest: forBullMQ ? null : 2,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    }
  };

  if (env.REDIS_URL) {
    const parsed = new URL(env.REDIS_URL);
    const useTls = parsed.protocol === 'rediss:';
    const options = {
      ...baseOptions,
      host: parsed.hostname,
      port: parsed.port ? Number.parseInt(parsed.port, 10) : useTls ? 6380 : 6379,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      ...(useTls ? { tls: {} } : {})
    };
    return options;
  }

  return {
    ...baseOptions,
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined
  };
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
