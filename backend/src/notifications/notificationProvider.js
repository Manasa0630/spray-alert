/**
 * Provider-independent notification provider interface.
 * Implement send(recipient, message, options) for Telegram, WhatsApp, SMS, etc.
 */

class NotificationDeliveryError extends Error {
  constructor(message, { retryable = true, code = 'DELIVERY_ERROR' } = {}) {
    super(message);
    this.name = 'NotificationDeliveryError';
    this.retryable = retryable;
    this.code = code;
  }
}

class NotificationProvider {
  get name() {
    throw new Error('NotificationProvider.name must be implemented');
  }

  async send(_recipient, _message, _options = {}) {
    throw new Error('NotificationProvider.send() must be implemented');
  }
}

module.exports = {
  NotificationProvider,
  NotificationDeliveryError
};
