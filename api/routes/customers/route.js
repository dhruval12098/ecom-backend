const express = require('express');
const { forgetCustomerLogin } = require('../../../middleware/auth');
const { CustomersService } = require('../../../services/customersService');
const { WelcomeService } = require('../../../services/welcomeService');

const router = express.Router();

// GET /api/customers
router.get('/', async (req, res) => {
  try {
    const data = await CustomersService.listCustomers();
    res.json({
      success: true,
      data,
      message: 'Customers fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch customers'
    });
  }
});

// GET /api/customers/profile?authUserId=...
router.get('/profile', async (req, res) => {
  try {
    const authUserId = req.admin ? req.query.authUserId : req.user.id;
    if (!authUserId) {
      return res.status(400).json({
        success: false,
        error: 'authUserId is required',
        message: 'authUserId is required'
      });
    }
    const data = await CustomersService.getCustomerByAuthUserId(authUserId);
    res.json({
      success: true,
      data,
      message: 'Customer profile fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch customer profile'
    });
  }
});

// POST /api/customers
router.post('/', async (req, res) => {
  try {
    const data = req.admin
      ? await CustomersService.upsertCustomer(req.body || {})
      : await CustomersService.saveOwnProfile(req.user, req.body || {});
    // A new account gets the welcome code too. Emails with news are a separate choice, made when signing up.
    if (!req.admin && !req.customer && req.user.email) {
      await WelcomeService.join({ email: req.user.email, source: 'account', wantsNews: req.user.metadata.wants_news === true })
        .catch((error) => console.error('Welcome code failed:', error.message));
    }
    res.status(201).json({
      success: true,
      data,
      message: 'Customer saved successfully'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to save customer'
    });
  }
});

// GET /api/customers/me/data - a copy of everything the shop keeps about the customer
router.get('/me/data', async (req, res) => {
  try {
    const data = req.customer ? await CustomersService.exportOwnData(req.customer) : { profile: null };
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to collect your data' });
  }
});

// DELETE /api/customers/me
router.delete('/me', async (req, res) => {
  if (!req.user) return res.status(403).json({ success: false, error: 'Only customers can delete their own account' });
  try {
    await CustomersService.deleteOwnAccount(req.user, req.customer);
    forgetCustomerLogin(req.user.id);
    return res.json({ success: true, message: 'Account deleted' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message, message: 'Failed to delete your account' });
  }
});

module.exports = router;
