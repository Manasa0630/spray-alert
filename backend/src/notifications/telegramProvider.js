const { NotificationProvider, NotificationDeliveryError } = require('./notificationProvider');

/**
 * Telegram Bot API notification provider.
 * Classifies permanent recipient errors (blocked bot, invalid chat, deactivated user)
 * as non-retryable so BullMQ does not retry them indefinitely.
 */
class TelegramProvider extends NotificationProvider {
  constructor(telegramBot) {
    super();
    if (!telegramBot || typeof telegramBot.sendMessage !== 'function') {
      throw new Error('TelegramProvider requires a valid bot instance with sendMessage()');
    }
    this.bot = telegramBot;
  }

  get name() {
    return 'telegram';
  }

  static classifyError(err) {
    const statusCode =
      (err.response && err.response.statusCode) ||
      (err.response && err.response.body && err.response.body.error_code) ||
      null;
    const description =
      (err.response && err.response.body && err.response.body.description) ||
      err.message ||
      'Unknown Telegram delivery error';

    const permanentPatterns = [
      /bot was blocked by the user/i,
      /chat not found/i,
      /user is deactivated/i,
      /bot can't initiate conversation/i,
      /have no rights to send a message/i,
      /PEER_ID_INVALID/i
    ];

    if (
      statusCode === 403 ||
      (statusCode === 400 && permanentPatterns.some((re) => re.test(description))) ||
      permanentPatterns.some((re) => re.test(description))
    ) {
      return new NotificationDeliveryError(description, {
        retryable: false,
        code: statusCode === 403 ? 'TELEGRAM_FORBIDDEN' : 'TELEGRAM_INVALID_RECIPIENT'
      });
    }

    if (statusCode === 429) {
      return new NotificationDeliveryError(`Telegram rate limited: ${description}`, {
        retryable: true,
        code: 'TELEGRAM_RATE_LIMITED'
      });
    }

    return new NotificationDeliveryError(description, {
      retryable: true,
      code: 'TELEGRAM_TEMPORARY_ERROR'
    });
  }

  async send(recipient, message, options = {}) {
    if (!recipient) {
      throw new NotificationDeliveryError('Missing Telegram chat ID.', {
        retryable: false,
        code: 'MISSING_RECIPIENT'
      });
    }

    try {
      const result = await this.bot.sendMessage(recipient, message, options);
      return {
        provider: this.name,
        messageId: result && result.message_id ? String(result.message_id) : null
      };
    } catch (err) {
      throw TelegramProvider.classifyError(err);
    }
  }
}

module.exports = { TelegramProvider };
