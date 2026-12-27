const express = require('express');
const { AdminsService } = require('../../../services/adminsService');
const { requireAdmin, signAdminToken } = require('../../../middleware/auth');
const { forgetAttempts } = require('../../../middleware/rateLimit');
const { ShopError, sendError } = require('../../../utils/shopError');

const router = express.Router();

if (!process.env.JWT_SECRET) {
  console.warn('JWT_SECRET is not set. Admin auth will fail.');
}

// POST /api/admin-auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password, code } = req.body || {};
    if (!email || !password) throw new ShopError('Email and password are required', { status: 400 });

    const admin = await AdminsService.checkLogin(email, password);
    if (!admin) throw new ShopError('Invalid credentials', { status: 401 });

    if (admin.two_step_on) {
      if (!code) throw new ShopError('Enter the code from your authenticator app', { status: 401, code: 'two_step' });
      if (!(await AdminsService.checkCode(admin, code))) {
        throw new ShopError('This code is not right or was already used', { status: 401, code: 'two_step' });
      }
    }

    const token = signAdminToken(admin);
    await forgetAttempts(req);
    return res.json({ success: true, data: { token, admin: { id: admin.id, email: admin.email, role: admin.role } } });
  } catch (error) {
    return sendError(res, error, 'Login failed');
  }
});

// GET /api/admin-auth/me
router.get('/me', requireAdmin, (req, res) => {
  const { id, email, role, twoStep } = req.admin;
  return res.json({ success: true, data: { id, email, role, twoStep } });
});

// POST /api/admin-auth/change-password
router.post('/change-password', requireAdmin, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) throw new ShopError('Current and new password are required', { status: 400 });
    await AdminsService.changeOwn(req.admin.id, { currentPassword, newPassword });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Failed to update password');
  }
});

// POST /api/admin-auth/change-credentials
router.post('/change-credentials', requireAdmin, async (req, res) => {
  try {
    const { currentPassword, newEmail, newPassword } = req.body || {};
    if (!currentPassword || !newEmail || !newPassword) {
      throw new ShopError('Current password, new email, and new password are required', { status: 400 });
    }
    await AdminsService.changeOwn(req.admin.id, { currentPassword, newEmail, newPassword });
    return res.json({ success: true });
  } catch (error) {
    return sendError(res, error, 'Failed to update credentials');
  }
});

// Two-step login: start gives the key for the app, confirm switches it on, off needs the password.
const twoStep = (work) => async (req, res) => {
  try {
    const data = await work(req.admin.id, req.body || {});
    AdminsService.forgetSessions();
    return res.json({ success: true, data: data ?? null });
  } catch (error) {
    return sendError(res, error, 'Two-step login was not changed');
  }
};
router.post('/two-step/start', requireAdmin, twoStep((id, { currentPassword }) => AdminsService.startTwoStep(id, currentPassword)));
router.post('/two-step/confirm', requireAdmin, twoStep((id, { code }) => AdminsService.confirmTwoStep(id, code)));
router.post('/two-step/off', requireAdmin, twoStep((id, { currentPassword }) => AdminsService.stopTwoStep(id, currentPassword)));

module.exports = router;
