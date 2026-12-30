const Farmer = require('../models/Farmer');
const { AppError } = require('../middleware/errorMiddleware');

async function getOrCreateFarmerByTelegramId(telegramChatId) {
  const chatId = String(telegramChatId).trim();
  if (!chatId) {
    throw new AppError('Telegram chat ID is required', 400);
  }

  let farmer = await Farmer.findOne({ telegramChatId: chatId });
  if (!farmer) {
    farmer = await Farmer.create({
      telegramChatId: chatId,
      registrationState: 'AWAITING_LANGUAGE',
      subscriptionStatus: 'ACTIVE',
      registrationDate: new Date()
    });
  }
  return farmer;
}

async function getFarmerByTelegramId(telegramChatId) {
  return Farmer.findOne({ telegramChatId: String(telegramChatId).trim() });
}

async function getFarmerById(id) {
  const farmer = await Farmer.findById(id);
  if (!farmer) {
    throw new AppError('Farmer not found', 404);
  }
  return farmer;
}

async function listFarmers({ page = 1, limit = 20, status, language, search } = {}) {
  const filter = {};
  if (status) filter.subscriptionStatus = status;
  if (language) filter.preferredLanguage = language;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { telegramChatId: { $regex: escaped, $options: 'i' } }
    ];
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Farmer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Farmer.countDocuments(filter)
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
}

async function updateFarmer(id, updates) {
  const farmer = await Farmer.findById(id);
  if (!farmer) {
    throw new AppError('Farmer not found', 404);
  }

  if (updates.notSprayedThisSeason === true) {
    farmer.notSprayedThisSeason = true;
    farmer.lastConfirmedSprayDate = null;
  } else if (updates.lastConfirmedSprayDate !== undefined) {
    farmer.lastConfirmedSprayDate = updates.lastConfirmedSprayDate;
    farmer.notSprayedThisSeason = updates.lastConfirmedSprayDate === null;
  }

  for (const field of [
    'name',
    'preferredLanguage',
    'subscriptionStatus',
    'latitude',
    'longitude'
  ]) {
    if (updates[field] !== undefined) {
      farmer[field] = updates[field];
    }
  }

  await farmer.save();
  return farmer;
}

async function getFarmerStats() {
  const [totalFarmers, activeFarmers, unsubscribedFarmers, completedRegistrations] =
    await Promise.all([
      Farmer.countDocuments({}),
      Farmer.countDocuments({ subscriptionStatus: 'ACTIVE' }),
      Farmer.countDocuments({ subscriptionStatus: 'UNSUBSCRIBED' }),
      Farmer.countDocuments({ registrationState: 'COMPLETED' })
    ]);

  return {
    totalFarmers,
    activeFarmers,
    unsubscribedFarmers,
    completedRegistrations
  };
}

async function getEligibleFarmersForWeatherCheck() {
  return Farmer.find({
    subscriptionStatus: 'ACTIVE',
    registrationState: 'COMPLETED',
    latitude: { $ne: null },
    longitude: { $ne: null }
  });
}

async function confirmSprayDateByTelegramId(telegramChatId, sprayDate, notSprayedThisSeason = false) {
  const farmer = await getFarmerByTelegramId(telegramChatId);
  if (!farmer) {
    throw new AppError('Farmer not found', 404);
  }

  if (notSprayedThisSeason) {
    farmer.notSprayedThisSeason = true;
    farmer.lastConfirmedSprayDate = null;
  } else {
    farmer.lastConfirmedSprayDate = sprayDate;
    farmer.notSprayedThisSeason = false;
  }

  await farmer.save();
  return farmer;
}

module.exports = {
  getOrCreateFarmerByTelegramId,
  getFarmerByTelegramId,
  getFarmerById,
  listFarmers,
  updateFarmer,
  getFarmerStats,
  getEligibleFarmersForWeatherCheck,
  confirmSprayDateByTelegramId
};
