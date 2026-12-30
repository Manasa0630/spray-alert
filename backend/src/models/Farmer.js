const mongoose = require('mongoose');

const REGISTRATION_STATES = [
  'IDLE',
  'AWAITING_NAME',
  'AWAITING_LOCATION',
  'AWAITING_SPRAY_DATE',
  'AWAITING_LANGUAGE',
  'COMPLETED',
  'UPDATING_SPRAY_DATE'
];

const LANGUAGES = ['en', 'kn'];
const SUBSCRIPTION_STATUSES = ['ACTIVE', 'UNSUBSCRIBED'];

const farmerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null
    },
    telegramChatId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true
    },
    latitude: {
      type: Number,
      min: -90,
      max: 90,
      default: null
    },
    longitude: {
      type: Number,
      min: -180,
      max: 180,
      default: null
    },
    preferredLanguage: {
      type: String,
      enum: LANGUAGES,
      default: 'kn'
    },
    lastConfirmedSprayDate: {
      type: Date,
      default: null
    },
    notSprayedThisSeason: {
      type: Boolean,
      default: false
    },
    registrationDate: {
      type: Date,
      default: Date.now
    },
    subscriptionStatus: {
      type: String,
      enum: SUBSCRIPTION_STATUSES,
      default: 'ACTIVE',
      index: true
    },
    registrationState: {
      type: String,
      enum: REGISTRATION_STATES,
      default: 'AWAITING_LANGUAGE',
      index: true
    },
    lastWeatherCheckAt: {
      type: Date,
      default: null
    },
    lastNoWindowAlertAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

farmerSchema.index({ subscriptionStatus: 1, registrationState: 1 });
farmerSchema.index({ latitude: 1, longitude: 1 });

farmerSchema.methods.isRegistered = function isRegistered() {
  return (
    this.registrationState === 'COMPLETED' &&
    Boolean(this.name) &&
    typeof this.latitude === 'number' &&
    typeof this.longitude === 'number'
  );
};

module.exports = mongoose.model('Farmer', farmerSchema);
module.exports.REGISTRATION_STATES = REGISTRATION_STATES;
module.exports.LANGUAGES = LANGUAGES;
module.exports.SUBSCRIPTION_STATUSES = SUBSCRIPTION_STATUSES;
