const farmerService = require('../../services/farmerService');
const { evaluateSprayDue } = require('../../rules/sprayRulesEngine');
const { DEFAULT_TIMEZONE, toLocalDateKey } = require('../../utils/dateUtils');
const {
  getTemplates,
  getLanguageKeyboard,
  getSprayDateKeyboard
} = require('./registrationHandler');

async function handleStart(bot, chatId) {
  const farmer = await farmerService.getOrCreateFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (farmer.isRegistered()) {
    if (farmer.subscriptionStatus === 'UNSUBSCRIBED') {
      farmer.subscriptionStatus = 'ACTIVE';
      await farmer.save();
    }
    await bot.sendMessage(farmer.telegramChatId, tpl.bot.alreadyRegistered(farmer.name));
    return;
  }

  farmer.registrationState = 'AWAITING_LANGUAGE';
  farmer.subscriptionStatus = 'ACTIVE';
  await farmer.save();
  await bot.sendMessage(farmer.telegramChatId, tpl.bot.bilingualWelcome, getLanguageKeyboard());
}

async function handleStatus(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (!farmer || !farmer.isRegistered()) {
    await bot.sendMessage(chatId, tpl.bot.notRegistered);
    return;
  }

  const dueInfo = evaluateSprayDue({
    lastConfirmedSprayDate: farmer.notSprayedThisSeason
      ? null
      : farmer.lastConfirmedSprayDate,
    currentDate: new Date()
  });

  const lastSprayLabel = farmer.notSprayedThisSeason || !farmer.lastConfirmedSprayDate
    ? tpl.bot.notSprayedThisSeasonButton
    : toLocalDateKey(farmer.lastConfirmedSprayDate, DEFAULT_TIMEZONE);

  const coords = `${farmer.latitude.toFixed(4)}, ${farmer.longitude.toFixed(4)}`;
  await bot.sendMessage(
    chatId,
    tpl.bot.statusSummary({
      name: farmer.name,
      language: farmer.preferredLanguage,
      subscriptionStatus: farmer.subscriptionStatus,
      lastSprayLabel,
      nextDueLabel: dueInfo.nextDueDateKey,
      coords
    })
  );
}

async function handleUpdate(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (!farmer || !farmer.isRegistered()) {
    await bot.sendMessage(chatId, tpl.bot.notRegistered);
    return;
  }

  farmer.registrationState = 'UPDATING_SPRAY_DATE';
  await farmer.save();
  await bot.sendMessage(chatId, tpl.bot.askSprayDate, getSprayDateKeyboard(farmer));
}

async function handleSprayed(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (!farmer || !farmer.isRegistered()) {
    await bot.sendMessage(chatId, tpl.bot.notRegistered);
    return;
  }

  const today = new Date();
  const dateKey = toLocalDateKey(today, DEFAULT_TIMEZONE);
  farmer.lastConfirmedSprayDate = today;
  farmer.notSprayedThisSeason = false;
  farmer.registrationState = 'COMPLETED';
  await farmer.save();

  await bot.sendMessage(chatId, tpl.bot.sprayConfirmed(dateKey), {
    reply_markup: { remove_keyboard: true }
  });
}

async function handleLanguage(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (!farmer) {
    await bot.sendMessage(chatId, tpl.bot.notRegistered);
    return;
  }

  await bot.sendMessage(chatId, tpl.bot.askLanguage, getLanguageKeyboard());
}

async function handleUnsubscribe(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);

  if (!farmer) {
    await bot.sendMessage(chatId, tpl.bot.notRegistered);
    return;
  }

  farmer.subscriptionStatus = 'UNSUBSCRIBED';
  await farmer.save();
  await bot.sendMessage(chatId, tpl.bot.unsubscribed, {
    reply_markup: { remove_keyboard: true }
  });
}

async function handleHelp(bot, chatId) {
  const farmer = await farmerService.getFarmerByTelegramId(chatId);
  const tpl = getTemplates(farmer);
  await bot.sendMessage(chatId, tpl.bot.help);
}

module.exports = {
  handleStart,
  handleStatus,
  handleUpdate,
  handleSprayed,
  handleLanguage,
  handleUnsubscribe,
  handleHelp
};
