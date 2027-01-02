const express = require('express');
const { readId } = require('../../../utils/readId');
const { ProductsService } = require('../../../services/productsService');
const router = express.Router();

// POST /api/inventory/bulk
router.post('/bulk', async (req, res) => {
  try {
    res.json({ success: true, data: await ProductsService.setStock(req.body?.ids, req.body?.stock) });
  } catch (error) {
    res.status(400).json({ success: false, error: error.message, message: 'Failed to change the stock' });
  }
});

// PUT /api/inventory/:id
router.put('/:id', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }

    const { stockQuantity, stockWas, inStock, lowStockLevel } = req.body || {};
    const updated = await ProductsService.updateInventory(id, {
      stockQuantity,
      stockWas,
      inStock,
      lowStockLevel
    });
    res.json({
      success: true,
      data: updated,
      message: 'Inventory updated successfully'
    });
  } catch (error) {
    if (error.message === 'Product not found') {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: 'Product not found'
      });
    }
    res.status(400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to update inventory'
    });
  }
});

module.exports = router;
