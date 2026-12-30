const express = require('express');
const farmerController = require('../controllers/farmerController');
const { requireAdminAuth } = require('../middleware/authMiddleware');
const {
  validate,
  validateObjectId,
  updateFarmerSchema,
  farmerQuerySchema
} = require('../middleware/validationMiddleware');

const router = express.Router();

router.use(requireAdminAuth);

router.get('/stats', farmerController.getStats);
router.get('/', validate(farmerQuerySchema, 'query'), farmerController.getFarmers);
router.get('/:id', validateObjectId('id'), farmerController.getFarmer);
router.patch(
  '/:id',
  validateObjectId('id'),
  validate(updateFarmerSchema, 'body'),
  farmerController.patchFarmer
);

module.exports = router;
