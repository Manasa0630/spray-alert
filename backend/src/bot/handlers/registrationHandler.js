const en = require('../../templates/en');
const kn = require('../../templates/kn');

function getTemplates(farmer) {
  if (!farmer || !farmer.preferredLanguage) {
    return kn;
  }
  return farmer.preferredLanguage === 'en' ? en : kn;
}

function getLanguageKeyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: 'ಕನ್ನಡ', callback_data: 'lang:kn' },
          { text: 'English', callback_data: 'lang:en' }
        ]
      ]
    }
  };
}

function getLocationKeyboard(farmer) {
  const tpl = getTemplates(farmer);
  return {
    reply_markup: {
      keyboard: [[{ text: tpl.bot.shareLocationButton, request_location: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  };
}

function getSprayDateKeyboard(farmer) {
  const tpl = getTemplates(farmer);
  return {
    reply_markup: {
      keyboard: [[{ text: tpl.bot.notSprayedThisSeasonButton }]],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  };
}

async function handleNameInput(bot, farmer, text) {
  const tpl = getTemplates(farmer);
  const name = (text || '').trim();

  if (name.length < 2 || name.length > 100 || name.startsWith('/')) {
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.invalidName);
    return;
  }

  farmer.name = name;
  farmer.registrationState = 'AWAITING_LOCATION';
  await farmer.save();

  await bot.sendMessage(
    farmer.telegramChatId,
    tpl.bot.askLocation,
    getLocationKeyboard(farmer)
  );
}

async function handleLanguageSelection(bot, farmer, lang) {
  const normalized = lang === 'en' ? 'en' : 'kn';
  const wasStartingOnboarding = farmer.registrationState === 'AWAITING_LANGUAGE';

  farmer.preferredLanguage = normalized;
  if (wasStartingOnboarding) {
    farmer.registrationState = 'AWAITING_NAME';
  }
  await farmer.save();

  const tpl = normalized === 'en' ? en : kn;
  if (wasStartingOnboarding) {
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.askName, {
      reply_markup: { remove_keyboard: true }
    });
    return;
  }

  await bot.sendMessage(farmer.telegramChatId, tpl.bot.languageUpdated, {
    reply_markup: { remove_keyboard: true }
  });
}

module.exports = {
  getTemplates,
  getLanguageKeyboard,
  getLocationKeyboard,
  getSprayDateKeyboard,
  handleNameInput,
  handleLanguageSelection
};
