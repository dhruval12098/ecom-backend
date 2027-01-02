const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const jwt = require('jsonwebtoken');
const { app, adminToken, api, db, login, start, stop, transports } = require('./helpers/testApp');
const { signOrderToken } = require('../middleware/auth');
const { getAccessLevel } = require('../middleware/accessPolicy');

before(start);
after(stop);

beforeEach(() => {
  db.reset();
  transports.length = 0;
  db.seed('store_settings', [{
    id: 1, store_name: 'Shop', tax_rate: 6, smtp_host: 'mail.shop.test', smtp_port: 465,
    smtp_email: 'shop@shop.test', smtp_password: 'saved-password'
  }]);
  db.seed('delivery_zones', [{ id: 1, country: 'belgium', city: 'Gent', postal_code: '9000', active: true }]);
  db.seed('products', [{ id: 1, name: 'Rice', slug: 'rice', price: 5, stock_quantity: 9, status: 'active' }]);
  db.seed('customers', [
    { id: 1, auth_user_id: 'user-a', email: 'a@mail.test', phone: '+321', full_name: 'Ann' },
    { id: 2, auth_user_id: 'user-b', email: 'b@mail.test', phone: '+322', full_name: 'Bob' }
  ]);
  db.seed('orders', [
    { id: 10, customer_id: 1, customer_email: 'a@mail.test', status: 'confirmed', order_number: 111 },
    { id: 20, customer_id: 2, customer_email: 'b@mail.test', status: 'confirmed', order_number: 222 }
  ]);
  db.seed('order_items', [{ id: 1, order_id: 10, product_id: 1, quantity: 1 }]);
  db.seed('customer_addresses', [
    { id: 1, customer_id: 1, label: 'Home', is_default: true },
    { id: 2, customer_id: 2, label: 'Home', is_default: true }
  ]);
  login('token-a', { id: 'user-a', email: 'a@mail.test' });
  login('token-b', { id: 'user-b', email: 'b@mail.test' });
});

// Reads the routes from the running app, so a new route is covered without editing this file.
const listRoutes = () =>
  app._router.stack.flatMap((layer) => {
    if (layer.route) return Object.keys(layer.route.methods).map((m) => [m.toUpperCase(), layer.route.path]);
    if (layer.name !== 'router') return [];
    const prefix = layer.regexp.source.match(/^\^((?:\\\/[\w-]+)+)/)[1].replace(/\\\//g, '/');
    return layer.handle.stack
      .filter((inner) => inner.route)
      .flatMap((inner) =>
        Object.keys(inner.route.methods).map((m) => [
          m.toUpperCase(),
          `${prefix}${inner.route.path === '/' ? '' : inner.route.path}`
        ])
      );
  });

const fill = (path) => path.replace(/:slug/g, 'terms').replace(/:\w+/g, '10');

test('every route that is not public refuses a caller without a login', async () => {
  const routes = listRoutes();
  assert.ok(routes.length > 150, `found only ${routes.length} routes`);
  let closed = 0;
  for (const [method, path] of routes) {
    const url = fill(path);
    if (getAccessLevel(method, url) === 'public') continue;
    const { status } = await api(method, url, { body: method === 'GET' ? undefined : {} });
    assert.ok([400, 401, 404].includes(status), `${method} ${path} answered ${status}`);
    if (getAccessLevel(method, url) !== 'order') assert.equal(status, 401, `${method} ${path}`);
    closed += 1;
  }
  assert.ok(closed > 100, `only ${closed} routes are closed`);
});

test('a customer login does not open any admin route', async () => {
  for (const [method, path] of listRoutes()) {
    const url = fill(path);
    if (!['admin', 'owner'].includes(getAccessLevel(method, url))) continue;
    const { status } = await api(method, url, { token: 'token-a', body: method === 'GET' ? undefined : {} });
    assert.equal(status, 401, `${method} ${path}`);
  }
});

test('the only public routes that change data are the expected ones', () => {
  const open = listRoutes()
    .filter(([method, path]) => method !== 'GET' && getAccessLevel(method, fill(path)) === 'public')
    .map(([method, path]) => `${method} ${path}`)
    .sort();
  assert.deepEqual(open, [
    'POST /api/admin-auth/login', 'POST /api/contact/messages', 'POST /api/coupons/validate',
    'POST /api/delivery-zones/validate', 'POST /api/guest-orders/request-otp', 'POST /api/guest-orders/verify',
    'POST /api/newsletter', 'POST /api/newsletter/leave', 'POST /api/orders', 'POST /api/orders/quote', 'POST /api/preview-links/open', 'POST /api/support/tickets', 'POST /api/worldline/webhook'
  ]);
});

test('unusual spellings of a path do not get past the guard', async () => {
  for (const url of ['/API/ORDERS', '/api/orders/', '/api//orders', '/api/Customers', '/api/products/1/../../customers', '/api/orders%2f']) {
    const { status } = await api('GET', url);
    assert.ok([401, 404].includes(status), `${url} answered ${status}`);
  }
  assert.equal((await api('HEAD', '/api/payments')).status, 401);
});

test('forged, unsigned and wrong-type tokens are refused', async () => {
  const forged = [
    jwt.sign({ id: 1, role: 'admin' }, 'other-secret'),
    jwt.sign({ id: 1, role: 'admin' }, '', { algorithm: 'none' }),
    jwt.sign({ id: 1, email: 'old@token.test' }, process.env.JWT_SECRET)
  ];
  forged.push(signOrderToken(10));
  for (const token of forged) assert.equal((await api('GET', '/api/customers', { token })).status, 401);
});

test('an admin can read and change data', async () => {
  for (const url of ['/api/orders', '/api/customers', '/api/payments', '/api/orders/20', '/api/customer-addresses?customerId=2']) {
    const { status, json } = await api('GET', url, { token: adminToken });
    assert.equal(status, 200, url);
    assert.ok(json.data, url);
  }
  assert.equal((await api('DELETE', '/api/products/1', { token: adminToken })).status, 200);
});

test('the shop pages work without a login', async () => {
  for (const url of ['/api/health', '/api/settings', '/api/categories', '/api/products/1', '/api/products/slug/rice', '/api/scheduled-pricing/active?productId=1']) {
    assert.equal((await api('GET', url)).status, 200, url);
  }
  assert.equal((await api('GET', '/api/settings', { token: 'login-service-down' })).status, 200);
  assert.equal((await api('GET', '/api/orders', { token: 'login-service-down' })).status, 503);
});

test('a customer sees only their own orders, profile and addresses', async () => {
  const token = 'token-a';
  const orders = await api('GET', '/api/orders?customerId=2&email=b@mail.test', { token });
  assert.deepEqual(orders.json.data.map((o) => o.id), [10]);
  assert.equal((await api('GET', '/api/orders/10', { token })).status, 200);
  assert.equal((await api('GET', '/api/orders/20', { token })).status, 404);
  assert.equal((await api('GET', '/api/worldline/checkout-status?orderId=20', { token })).status, 404);
  assert.equal((await api('GET', '/api/customers/profile?authUserId=user-b', { token })).json.data.id, 1);

  const addresses = await api('GET', '/api/customer-addresses?customerId=2', { token });
  assert.deepEqual(addresses.json.data.map((a) => a.id), [1]);
  await api('PUT', '/api/customer-addresses/2', { token, body: { customerId: 2, label: 'Hacked' } });
  await api('DELETE', '/api/customer-addresses/2?customerId=2', { token });
  assert.equal(db.table('customer_addresses').find((a) => a.id === 2)?.label, 'Home');
});

test('a login cannot take over another profile', async () => {
  login('token-x', { id: 'user-x', email: 'x@mail.test' });
  const taken = await api('POST', '/api/customers', {
    token: 'token-x', body: { auth_user_id: 'user-a', email: 'a@mail.test', phone: '+321' }
  });
  assert.equal(taken.status, 400);
  const created = await api('POST', '/api/customers', { token: 'token-x', body: { full_name: 'X', phone: '+321' } });
  assert.equal(created.status, 201);
  assert.equal(created.json.data.auth_user_id, 'user-x');
  assert.equal(db.table('customers').find((c) => c.id === 1).auth_user_id, 'user-a');
});

test('an unconfirmed email gives no access to that person\'s data', async () => {
  login('token-fake', { id: 'user-fake', email: 'a@mail.test', confirmed: false });
  await api('POST', '/api/customers', { token: 'token-fake', body: { full_name: 'Fake' } });
  assert.equal((await api('GET', '/api/orders/10', { token: 'token-fake' })).status, 404);
  assert.deepEqual((await api('GET', '/api/orders', { token: 'token-fake' })).json.data, []);
});

test('a confirmed login picks up an earlier guest profile, whatever the letter case', async () => {
  db.seed('customers', [{ id: 9, auth_user_id: null, email: 'Guest_One@Mail.test', full_name: 'Guest' }]);
  login('token-g', { id: 'user-g', email: 'guest_one@mail.test', metadata: { full_name: 'Signup Name' } });
  const { json } = await api('POST', '/api/customers', { token: 'token-g', body: {} });
  assert.equal(json.data.id, 9);
  assert.equal(json.data.auth_user_id, 'user-g');
});

test('guest code: works once, then opens only that guest\'s orders', async () => {
  const { GuestOrderOtpService } = require('../services/guestOrderOtpService');
  const { code } = await GuestOrderOtpService.createOtp('a@mail.test');
  const verify = () => api('POST', '/api/guest-orders/verify', { body: { email: 'a@mail.test', code } });
  const results = await Promise.all([verify(), verify(), verify()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);
  const pass = results.find((r) => r.status === 200).json.accessToken;
  assert.equal((await api('GET', '/api/orders/10', { orderToken: pass })).status, 200);
  assert.equal((await api('GET', '/api/orders/20', { orderToken: pass })).status, 404);
  assert.equal((await verify()).status, 400);
});

test('the email password never leaves the server and an empty value keeps it', async () => {
  const visitor = await api('GET', '/api/settings');
  assert.equal(visitor.json.data.store_name, 'Shop');
  assert.ok(!/smtp/.test(visitor.text));
  const admin = await api('GET', '/api/settings', { token: adminToken });
  assert.equal(admin.json.data.smtp_host, 'mail.shop.test');
  assert.equal(admin.json.data.smtp_password_set, true);
  assert.ok(!admin.text.includes('saved-password'));
  const saved = await api('PUT', '/api/settings', { token: adminToken, body: { store_name: 'New', smtp_password: null } });
  assert.ok(!saved.text.includes('saved-password'));
  assert.equal(db.table('store_settings')[0].smtp_password, 'saved-password');
});

test('the mail tester does not send the saved password to another server', async () => {
  const send = (body) => api('POST', '/api/settings/test-smtp', { token: adminToken, body });
  assert.equal((await send({ smtp_host: 'evil.test' })).status, 400);
  assert.equal(transports.length, 0);
  assert.equal((await send({ smtp_host: 'mail.shop.test' })).status, 200);
});

test('coupons: one code can be checked, the list stays private', async () => {
  db.seed('coupons', [{ id: 1, code: 'SAVE10', discount_type: 'percentage', discount_value: 10, status: 'active' }]);
  const check = (code) => api('POST', '/api/coupons/validate', { body: { code } });
  assert.equal((await check('save10')).json.data.discount_value, 10);
  for (const code of ['%', 'SAVE__', 'NOPE', '', null, { a: 1 }]) assert.equal((await check(code)).status, 404, String(code));
  assert.equal((await api('GET', '/api/coupons')).status, 401);
});

test('reviews need the order, and reviewer emails are hidden', async () => {
  const review = { order_id: 10, order_item_id: 1, rating: 5, reviewer_email: 'a@mail.test', auth_user_id: 'user-a' };
  assert.equal((await api('POST', '/api/product-reviews', { body: review })).status, 404);
  assert.equal((await api('POST', '/api/product-reviews', { token: 'token-b', body: review })).status, 404);
  assert.equal((await api('POST', '/api/product-reviews', { token: 'token-a', body: review })).status, 201);
  db.table('product_reviews')[0].is_published = false;
  const hidden = await api('GET', '/api/product-reviews?productId=1&published=false');
  assert.equal(hidden.json.data.reviews.length, 0);
  db.table('product_reviews')[0].is_published = true;
  const shown = await api('GET', '/api/product-reviews?productId=1');
  assert.equal(shown.json.data.reviews.length, 1);
  assert.ok(!shown.text.includes('a@mail.test'));
});

test('naming your own order in one place does not open another order named elsewhere', async () => {
  const review = { order_id: 20, order_item_id: 2, rating: 1 };
  db.seed('order_items', [{ id: 2, order_id: 20, product_id: 1, quantity: 1 }]);
  const attempts = [
    ['/api/product-reviews?orderId=10', review],
    ['/api/product-reviews', { ...review, order: { id: 10 } }],
    ['/api/worldline/hosted-checkout?orderId=10', { order: { id: 20, total_amount: 5 }, amount: 5 }],
    ['/api/worldline/hosted-checkout', { order: { id: 20, total_amount: 5 }, order_id: 10, amount: 5 }]
  ];
  for (const [url, body] of attempts) {
    assert.equal((await api('POST', url, { token: 'token-a', body })).status, 404, `${url} ${JSON.stringify(body)}`);
  }
  assert.equal(db.table('product_reviews').length, 0);
});

test('support: nobody can reply as staff or read another ticket', async () => {
  const ticket = await api('POST', '/api/support/tickets', { token: 'token-a', body: { message: 'Hi', user_id: 'user-b' } });
  assert.equal(ticket.json.data.user_id, 'user-a');
  const url = `/api/support/tickets/${ticket.json.data.id}/messages`;
  const body = { message: 'Pay here', sender_role: 'admin' };
  assert.equal((await api('POST', url, { body })).status, 401);
  assert.equal((await api('POST', url, { token: 'token-b', body })).status, 404);
  assert.equal((await api('POST', url, { token: 'token-a', body })).json.data.sender_role, 'user');
});

test('the email queue needs its key', async () => {
  const url = '/api/orders/email-queue/process';
  assert.equal((await api('POST', url, { body: {} })).status, 401);
  assert.equal((await api('GET', `${url}?key=wrong`)).status, 401);
  assert.equal((await api('GET', url, { headers: { 'x-cron-key': 'test-cron-key' } })).status, 200);
  assert.equal((await api('GET', url, { token: 'test-cron-key' })).status, 200);
});
