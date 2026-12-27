const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { AdminsService } = require('../services/adminsService');

const ADMIN_TOKEN_TTL = '7d';
const ORDER_TOKEN_TTL = '48h';
const GUEST_TOKEN_TTL = '1h';
const CUSTOMER_CACHE_MS = 60 * 1000;
const CUSTOMER_CACHE_MAX = 1000;

const getSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return secret;
};

// Order and guest tokens are signed with their own key, so they can never pass as admin tokens.
const getOrderAccessKey = () =>
  crypto.createHmac('sha256', getSecret()).update('order-access-v1').digest('hex');

const verify = (token, key) => {
  try {
    return jwt.verify(token, key, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
};

const readBearer = (req) => {
  const header = String(req.headers.authorization || '');
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
};

const signAdminToken = ({ id, email, session_version: version }) =>
  jwt.sign({ id, email, role: 'admin', version }, getSecret(), { expiresIn: ADMIN_TOKEN_TTL });

// Gives the login as it is now, with its role, or null when it was removed or changed.
const verifyAdminToken = async (token) => {
  if (!token || !process.env.JWT_SECRET) return null;
  const decoded = verify(token, getSecret());
  if (decoded?.role !== 'admin' || !decoded.id) return null;
  try {
    return await AdminsService.findSession(decoded);
  } catch (error) {
    console.error('Admin login not checked:', error.message);
    throw Object.assign(new Error('Login service is unavailable'), { statusCode: 503 });
  }
};

const signOrderToken = (orderId) =>
  jwt.sign({ kind: 'order', orderId: Number(orderId) }, getOrderAccessKey(), { expiresIn: ORDER_TOKEN_TTL });

const signGuestToken = (email) =>
  jwt.sign({ kind: 'guest', email: String(email).toLowerCase() }, getOrderAccessKey(), { expiresIn: GUEST_TOKEN_TTL });

const verifyOrderAccessToken = (token) =>
  token && process.env.JWT_SECRET ? verify(token, getOrderAccessKey()) : null;

const customerCache = new Map();

// Asks Supabase who owns this login token. Only verified contact details are returned.
const verifyCustomerToken = async (token) => {
  if (!token) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const hit = customerCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.user;

  const { data, error } = await createAdminClient().auth.getUser(token);
  if (error) {
    if (!error.status || error.status >= 500) {
      const unavailable = new Error('Login service is unavailable');
      unavailable.statusCode = 503;
      throw unavailable;
    }
    return null;
  }
  if (!data?.user?.id) return null;

  const user = {
    id: data.user.id,
    email: data.user.email && data.user.email_confirmed_at ? data.user.email.toLowerCase() : null,
    phone: data.user.phone && data.user.phone_confirmed_at ? data.user.phone : null,
    metadata: data.user.user_metadata || {}
  };
  if (customerCache.size >= CUSTOMER_CACHE_MAX) customerCache.clear();
  customerCache.set(key, { user, expiresAt: Date.now() + CUSTOMER_CACHE_MS });
  return user;
};

/** After an account is deleted, its login must stop working at once. */
const forgetCustomerLogin = (userId) => {
  for (const [key, { user }] of customerCache) if (user.id === userId) customerCache.delete(key);
};

// The access check already read the login; this only guards a route that is opened by mistake.
const requireAdmin = (req, res, next) =>
  req.admin ? next() : res.status(401).json({ success: false, error: 'Please log in', message: 'Admin login required' });

module.exports = {
  forgetCustomerLogin,
  readBearer,
  requireAdmin,
  signAdminToken,
  signGuestToken,
  signOrderToken,
  verifyAdminToken,
  verifyCustomerToken,
  verifyOrderAccessToken
};
