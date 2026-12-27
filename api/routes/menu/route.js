const express = require('express');
const { MenuService } = require('../../../services/menuService');
const router = express.Router();

// GET /api/menu - everything the top and bottom of every shop page need, in one small answer
router.get('/', async (req, res) => {
  try {
    res.json({ success: true, data: await MenuService.getMenu() });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to fetch the menu' });
  }
});

module.exports = router;
