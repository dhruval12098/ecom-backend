const express = require('express');
const { ReportsService } = require('../../../services/reportsService');

const router = express.Router();

// GET /api/reports/orders?from=YYYY-MM-DD&to=YYYY-MM-DD&status=delivered
router.get('/orders', async (req, res) => {
  try {
    const [from, to, status] = ['from', 'to', 'status'].map((key) => String(req.query[key] || '').trim());
    res.json({ success: true, data: await ReportsService.getOrders({ from, to, status }) });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to fetch report data' });
  }
});

// GET /api/reports/dashboard
router.get('/dashboard', async (req, res) => {
  try {
    res.json({ success: true, data: await ReportsService.getDashboard() });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to load the dashboard' });
  }
});

module.exports = router;
