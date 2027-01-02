// Limits on requests that can be abused: guessing passwords and codes, flooding orders, emails or payment pages.
// Counts live in the database, because every server copy on Vercel has its own memory.
const crypto = require('crypto');
const net = require('net');
const { createAdminClient } = require('../supabase/config/supabaseClient');

const MINUTE = 60;

// On Vercel this header is written by Vercel itself, so a visitor cannot choose it. Elsewhere it proves nothing.
const readAddress = (req) => {
  const address = (process.env.VERCEL && String(req.headers['x-real-ip'] || '').trim()) || req.socket.remoteAddress || 'unknown';
  if (!net.isIPv6(address) || address.startsWith('::ffff:')) return address.replace('::ffff:', '');
  // One home or phone owns a whole IPv6 block, so the block counts as one visitor.
  const [head, tail = ''] = address.toLowerCase().split('::');
  const start = head.split(':').filter(Boolean);
  const end = tail.split(':').filter(Boolean);
  return [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end].slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':');
};

const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim().toLowerCase().slice(0, 200) : '');
const by = {
  address: readAddress,
  email: (field = 'email') => (req) => text(req.body?.[field]),
  // Trying codes one after another must not be free just because the price is asked at the same time.
  addressWithCoupon: (req) => (text(req.body?.coupon_code) ? readAddress(req) : ''),
  order: (req) => text(req.body?.order?.id ?? req.query.orderId),
  admin: (req) => text(req.admin?.id)
};

// Several shoppers can share one address (a phone network, a student house), so those limits are wide.
// [method and path, [what is counted, requests, seconds], …]
const RULES = [
  ['POST /api/admin-auth/login', [by.address, 10, 15 * MINUTE], [by.email(), 50, 15 * MINUTE]],
  ['POST /api/admin-auth/(change-(password|credentials)|two-step/(start|confirm|off))', [by.admin, 10, 15 * MINUTE]],
  ['POST /api/orders', [by.address, 30, 10 * MINUTE], [by.email('customer_email'), 10, 10 * MINUTE]],
  ['POST /api/orders/quote', [by.address, 600, 10 * MINUTE], [by.addressWithCoupon, 100, 10 * MINUTE]],
  ['GET /api/customers/me/data', [by.address, 10, 10 * MINUTE]],
  ['DELETE /api/customers/me', [by.address, 10, 10 * MINUTE]],
  ['POST /api/worldline/hosted-checkout', [by.order, 10, 10 * MINUTE], [by.address, 40, 10 * MINUTE]],
  ['GET /api/worldline/checkout-status', [by.order, 30, 10 * MINUTE], [by.address, 100, 10 * MINUTE]],
  ['POST /api/guest-orders/request-otp', [by.address, 10, 15 * MINUTE], [by.email(), 5, 15 * MINUTE]],
  ['POST /api/guest-orders/verify', [by.address, 30, 15 * MINUTE], [by.email(), 15, 15 * MINUTE]],
  ['POST /api/coupons/validate', [by.address, 30, 10 * MINUTE]],
  ['POST /api/contact/messages', [by.address, 10, 10 * MINUTE]],
  ['POST /api/newsletter', [by.address, 10, 10 * MINUTE], [by.email(), 5, 15 * MINUTE]],
  ['POST /api/newsletter/leave', [by.address, 20, 10 * MINUTE]],
  ['POST /api/support/tickets', [by.address, 10, 10 * MINUTE]],
  ['POST /api/support/tickets/[^/]+/messages', [by.address, 40, 10 * MINUTE]],
  ['POST /api/product-reviews', [by.address, 20, 10 * MINUTE]]
].map(([route, ...limits]) => ({ route: new RegExp(`^${route}$`, 'i'), name: route, limits }));

// An admin works for many customers, so only the login checks apply to them.
const appliesTo = (req, rule) => !req.admin || rule.name.includes('/admin-auth/');

// Addresses and emails are stored only as a code that cannot be turned back.
const makeKey = (name, index, who) =>
  crypto.createHmac('sha256', process.env.JWT_SECRET || '').update(`${name}|${index}|${who}`).digest('base64url');

const findRule = (req) => {
  const path = `${req.baseUrl}${req.path}`.replace(/\/+$/, '');
  return RULES.find(({ route }) => route.test(`${req.method} ${path}`));
};

const rateLimit = async (req, res, next) => {
  const rule = findRule(req);
  if (!rule || !appliesTo(req, rule)) return next();
  const counted = rule.limits
    .map(([who, limit, seconds], index) => ({ who: who(req), limit, seconds, index }))
    .filter(({ who }) => who);
  try {
    const waits = await Promise.all(counted.map(async ({ who, limit, seconds, index }) => {
      const { data, error } = await createAdminClient().rpc('count_request', {
        p_key: makeKey(rule.name, index, who), p_limit: limit, p_seconds: seconds
      });
      if (error) throw new Error(error.message);
      return data;
    }));
    const wait = Math.max(0, ...waits);
    if (!wait) return next();
    const minutes = Math.ceil(wait / 60);
    const message = `Too many attempts. Please try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    res.setHeader('Retry-After', String(wait));
    return res.status(429).json({ success: false, error: message, message, code: 'too_many' });
  } catch (error) {
    // A counter that does not work must not close the shop.
    console.error('Request limit not checked:', error.message);
    return next();
  }
};

// After a correct login the earlier tries no longer count.
const forgetAttempts = async (req) => {
  const rule = findRule(req);
  const keys = (rule?.limits || []).map(([who], index) => makeKey(rule.name, index, who(req)));
  const { error } = await createAdminClient().from('rate_limits').delete().in('key', keys);
  if (error) console.error('Could not reset the request limit:', error.message);
};

const clearOldCounts = async () => {
  const { error } = await createAdminClient().from('rate_limits').delete().lte('resets_at', new Date().toISOString());
  if (error) throw new Error(error.message);
};

module.exports = { clearOldCounts, forgetAttempts, rateLimit, readAddress };
