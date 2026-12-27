const crypto = require('crypto');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { CustomersService } = require('../services/customersService');
const { getAccessLevel } = require('./accessPolicy');
const { readBearer, verifyAdminToken, verifyCustomerToken, verifyOrderAccessToken } = require('./auth');

const deny = (res, status, error) => res.status(status).json({ success: false, error, message: error });

const sameText = (a, b) => {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
};

// Reads the order id from the one place each route uses. Checking any other place would let
// a caller show us their own order while the route acts on someone else's.
const ORDER_ID_SOURCES = {
  '/api/worldline/checkout-status': (req) => req.query.orderId,
  '/api/worldline/hosted-checkout': (req) => req.body?.order?.id,
  '/api/product-reviews': (req) => req.body?.order_id
};

const readOrderId = (req) => {
  const fromPath = req.path.match(/^\/api\/orders\/(\d+)/i);
  const path = req.path.toLowerCase().replace(/\/+$/, '');
  const value = fromPath ? fromPath[1] : ORDER_ID_SOURCES[path]?.(req);
  const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '';
  return /^\d{1,15}$/.test(text) ? Number(text) : null;
};

const loadCustomer = async (req) => {
  if (!req.user) return null;
  if (req.customer === undefined) {
    req.customer = await CustomersService.getCustomerByAuthUserId(req.user.id);
  }
  return req.customer;
};

const ownsOrder = async (req, order) => {
  const customer = await loadCustomer(req);
  if (customer && order.customer_id && Number(order.customer_id) === Number(customer.id)) return 'customer';

  const orderEmail = String(order.customer_email || '').trim().toLowerCase();
  if (orderEmail && req.user?.email === orderEmail) return 'email';

  const grant = verifyOrderAccessToken(String(req.headers['x-order-token'] || ''));
  if (grant?.kind === 'order' && Number(grant.orderId) === Number(order.id)) return 'token';
  if (grant?.kind === 'guest' && orderEmail && grant.email === orderEmail) return 'token';
  return null;
};

const checkOrderAccess = async (req, res, next) => {
  const orderId = readOrderId(req);
  if (!orderId) return deny(res, 400, 'A valid order is required');

  const { data: order, error } = await createAdminClient()
    .from('orders')
    .select('id, customer_id, customer_email')
    .eq('id', orderId)
    .maybeSingle();
  if (error) throw new Error(`Database error: ${error.message}`);

  // The same answer for "missing" and "not yours", so order numbers cannot be probed.
  const via = order ? await ownsOrder(req, order) : null;
  if (!via) return deny(res, 404, 'Order not found');
  req.orderAccess = { orderId, via };
  return next();
};

const checkCronAccess = (req, res, next) => {
  const key = process.env.EMAIL_QUEUE_CRON_KEY || '';
  const provided = req.headers['x-cron-key'] || req.query.key || readBearer(req);
  if (key && provided && sameText(provided, key)) return next();
  return deny(res, 401, 'Scheduler key required');
};

const accessControl = async (req, res, next) => {
  try {
    const level = getAccessLevel(req.method, req.path);
    const token = readBearer(req);

    try {
      req.admin = await verifyAdminToken(token);
    } catch (error) {
      if (level !== 'public') throw error;
      req.admin = null;
    }
    if (req.admin) {
      return level === 'owner' && req.admin.role !== 'owner' ? deny(res, 403, 'Only the shop owner can do this') : next();
    }
    if (level === 'admin' || level === 'owner') return deny(res, 401, 'Admin login required');
    if (level === 'cron') return checkCronAccess(req, res, next);

    try {
      req.user = await verifyCustomerToken(token);
    } catch (error) {
      // A public page must keep working when the login service is down.
      if (level !== 'public') throw error;
      req.user = null;
    }

    if (level === 'public') return next();
    if (level === 'order') return await checkOrderAccess(req, res, next);
    if (!req.user) return deny(res, 401, 'Please log in');
    await loadCustomer(req);
    return next();
  } catch (error) {
    if (error.statusCode === 503) return deny(res, 503, error.message);
    return next(error);
  }
};

module.exports = { accessControl, loadCustomer };
