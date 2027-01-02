const express = require('express');
const { DealsService } = require('../../../services/dealsService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();

// GET /api/deals - the products that are in Tulsi Deals now
router.get('/', async (req, res) => {
  try {
    res.json({ success: true, data: await DealsService.list() });
  } catch (error) {
    sendError(res, error, 'Failed to fetch the deals');
  }
});

module.exports = router;
