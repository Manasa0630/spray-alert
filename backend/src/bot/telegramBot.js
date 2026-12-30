const TelegramBot = require('node-telegram-bot-api');
const { env } = require('../config/env');
const farmerService = require('../services/farmerService');
const commandHandler = require('./handlers/commandHandler');
const registrationHandler = require('./handlers/registrationHandler');
const locationHandler = require('./handlers/locationHandler');
const sprayDateHandler = require('./handlers/sprayDateHandler');
const logger = require('../utils/logger');

let botInstance = null;

const COMMAND_HANDLERS = {
  '/start': commandHandler.handleStart,
  '/status': commandHandler.handleStatus,
  '/update': commandHandler.handleUpdate,
  '/sprayed': commandHandler.handleSprayed,
  '/language': commandHandler.handleLanguage,
  '/unsubscribe': commandHandler.handleUnsubscribe,
  '/help': commandHandler.handleHelp
};

function createTelegramBotClient(token = env.TELEGRAM_BOT_TOKEN, { polling = false } = {}) {
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is required to initialize Telegram bot');
  }
  return new TelegramBot(token, { polling });
}

function registerBotHandlers(bot) {
  bot.on('callback_query', async (query) => {
    const chatId = String(query.message.chat.id);
    const data = query.data || '';
    try {
      await bot.answerCallbackQuery(query.id);
      if (data.startsWith('lang:')) {
        const lang = data.split(':')[1];
        const farmer = await farmerService.getFarmerByTelegramId(chatId);
        if (farmer) {
          await registrationHandler.handleLanguageSelection(bot, farmer, lang);
        }
      }
    } catch (err) {
      logger.error('Telegram callback_query error', { chatId, error: err.message });
    }
  });

  bot.on('message', async (msg) => {
    const chatId = String(msg.chat.id);
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';

    try {
      // Dispatch slash commands first
      if (text.startsWith('/')) {
        const command = text.split(/\s+/)[0].split('@')[0].toLowerCase();
        const handler = COMMAND_HANDLERS[command];
        if (handler) {
          await handler(bot, chatId);
          return;
        }
      }

      const farmer = await farmerService.getFarmerByTelegramId(chatId);
      if (!farmer) {
        await commandHandler.handleStart(bot, chatId);
        return;
      }

      if (msg.location) {
        if (farmer.registrationState === 'AWAITING_LOCATION') {
          await locationHandler.handleLocationInput(bot, farmer, msg.location);
        } else {
          await commandHandler.handleHelp(bot, chatId);
        }
        return;
      }

      switch (farmer.registrationState) {
        case 'AWAITING_NAME':
          await registrationHandler.handleNameInput(bot, farmer, text);
          break;
        case 'AWAITING_LOCATION':
          await locationHandler.handleLocationInput(bot, farmer, null);
          break;
        case 'AWAITING_SPRAY_DATE':
        case 'UPDATING_SPRAY_DATE':
          await sprayDateHandler.handleSprayDateInput(bot, farmer, text);
          break;
        case 'AWAITING_LANGUAGE': {
          const normalizedText = text.toLowerCase();
          if (normalizedText === 'ಕನ್ನಡ' || normalizedText === 'kannada' || normalizedText === 'kn') {
            await registrationHandler.handleLanguageSelection(bot, farmer, 'kn');
          } else if (normalizedText === 'english' || normalizedText === 'en') {
            await registrationHandler.handleLanguageSelection(bot, farmer, 'en');
          } else {
            await bot.sendMessage(
              chatId,
              registrationHandler.getTemplates(farmer).bot.bilingualWelcome,
              registrationHandler.getLanguageKeyboard()
            );
          }
          break;
        }
        default:
          await commandHandler.handleHelp(bot, chatId);
          break;
      }
    } catch (err) {
      logger.error('Telegram message handler error', { chatId, error: err.message });
      try {
        const farmer = await farmerService.getFarmerByTelegramId(chatId).catch(() => null);
        const tpl = registrationHandler.getTemplates(farmer);
        await bot.sendMessage(chatId, tpl.bot.genericError);
      } catch (_ignore) {
        // Ignore secondary send errors
      }
    }
  });

  bot.on('polling_error', (err) => {
    logger.error('Telegram polling error', { error: err.message });
  });
}

function startTelegramBot() {
  if (!env.TELEGRAM_BOT_TOKEN) {
    logger.warn('TELEGRAM_BOT_TOKEN not set; Telegram bot polling is disabled');
    return null;
  }
  if (!env.TELEGRAM_BOT_ENABLED) {
    logger.info('TELEGRAM_BOT_ENABLED=false; Telegram bot polling skipped');
    return null;
  }
  if (botInstance) return botInstance;

  botInstance = createTelegramBotClient(env.TELEGRAM_BOT_TOKEN, { polling: true });
  registerBotHandlers(botInstance);
  logger.info('Telegram bot started with polling');
  return botInstance;
}

async function stopTelegramBot() {
  if (botInstance) {
    await botInstance.stopPolling();
    botInstance = null;
    logger.info('Telegram bot polling stopped');
  }
}

module.exports = {
  createTelegramBotClient,
  registerBotHandlers,
  startTelegramBot,
  stopTelegramBot
};
