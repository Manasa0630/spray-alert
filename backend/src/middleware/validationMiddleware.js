const Joi = require('joi');
const mongoose = require('mongoose');

function validate(schema, source = 'body') {
  return (req, res, next) => {
    const { error, value } = schema.validate(req[source], {
      abortEarly: false,
      stripUnknown: true
    });

    if (error) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: error.details.map((d) => ({
          field: d.path.join('.'),
          message: d.message
        }))
      });
    }

    req[source] = value;
    return next();
  };
}

function validateObjectId(paramName = 'id') {
  return (req, res, next) => {
    const id = req.params[paramName];
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: `Invalid ${paramName} parameter.`
      });
    }
    return next();
  };
}

const adminLoginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(1).required()
});

const updateFarmerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),
  preferredLanguage: Joi.string().valid('en', 'kn'),
  subscriptionStatus: Joi.string().valid('ACTIVE', 'UNSUBSCRIBED'),
  lastConfirmedSprayDate: Joi.date().iso().allow(null),
  notSprayedThisSeason: Joi.boolean(),
  latitude: Joi.number().min(-90).max(90),
  longitude: Joi.number().min(-180).max(180)
}).min(1);

const farmerQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid('ACTIVE', 'UNSUBSCRIBED'),
  language: Joi.string().valid('en', 'kn'),
  search: Joi.string().trim().max(100).allow('')
});

const alertQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid('PENDING', 'PROCESSING', 'SENT', 'FAILED'),
  alertType: Joi.string().valid('DRY_WINDOW', 'NO_DRY_WINDOW'),
  farmerId: Joi.string().hex().length(24)
});

module.exports = {
  validate,
  validateObjectId,
  adminLoginSchema,
  updateFarmerSchema,
  farmerQuerySchema,
  alertQuerySchema
};
