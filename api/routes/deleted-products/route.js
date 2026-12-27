const express = require('express');
const { DeletedProductsService } = require('../../../services/deletedProductsService');

const router = express.Router();
const answer = (work) => async (req, res) => {
  try {
    res.json({ success: true, data: await work(req) });
  } catch (error) {
    res.status(error.status || 500).json({ success: false, error: error.message });
  }
};

// GET /api/deleted-products - products and meals that can be put back
router.get('/', answer(() => DeletedProductsService.list()));

// POST /api/deleted-products/:id/restore
router.post('/:id(\\d+)/restore', answer(async (req) => ({ id: await DeletedProductsService.restore(Number(req.params.id)) })));

module.exports = router;
