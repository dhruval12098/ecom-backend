// A small shop in a real Postgres, with a local stand-in for Worldline. Shared by the order and payment tests.
process.env.TEST_DB = 'postgres';
const WEBHOOK = { key: 'webhook-key', secret: 'webhook-secret' };
Object.assign(process.env, {
  WORLDLINE_API_KEY: 'test', WORLDLINE_API_SECRET: 'test', WORLDLINE_PSPID: 'TESTMID', WORLDLINE_CURRENCY_CODE: 'EUR',
  WORLDLINE_WEBHOOK_KEY: WEBHOOK.key, WORLDLINE_WEBHOOK_SECRET: WEBHOOK.secret,
  WORLDLINE_RETURN_URL: 'http://127.0.0.1/checkout/confirmation'
});
const gateway = require('./fakeGateway');
const shop = require('./testApp');
const { api, adminToken, db } = shop;

const start = async (options) => {
  await new Promise((resolve) => gateway.server.listen(0, '127.0.0.1', resolve));
  process.env.WORLDLINE_API_BASE_URL = `http://127.0.0.1:${gateway.server.address().port}`;
  await shop.start(options);
};
const stop = async () => {
  gateway.server.closeAllConnections();
  gateway.server.close();
  await shop.stop();
};

const fill = async () => {
  await db.reset();
  gateway.reset();
  await db.seed('store_settings', [{ id: 1, store_name: 'Shop', excluded_free_shipping_category_ids: [2] }]);
  await db.seed('vat_rates', [
    { id: 1, name: 'Food', percentage: 6, is_default: true }, { id: 2, name: 'Middle', percentage: 12 }, { id: 3, name: 'Normal', percentage: 21 }
  ]);
  await db.seed('categories', [{ id: 1, name: 'Food', slug: 'food' }, { id: 2, name: 'Heavy', slug: 'heavy' }]);
  await db.seed('subcategories', [{ id: 1, category_id: 1, name: 'Rice', slug: 'rice' }, { id: 2, category_id: 2, name: 'Bags', slug: 'bags' }]);
  await db.seed('products', [
    { id: 1, subcategory_id: 1, name: 'Rice', slug: 'rice', price: 10, stock_quantity: 10, in_stock: true, weight: '1 kg' },
    { id: 2, subcategory_id: 1, name: 'Saffron', slug: 'saffron', price: 80, stock_quantity: 1, in_stock: true, vat_rate_id: 3 },
    { id: 3, subcategory_id: 1, name: 'Tea', slug: 'tea', price: 4, stock_quantity: 5, in_stock: true },
    { id: 4, subcategory_id: 2, name: 'Big bag', slug: 'big-bag', price: 30, stock_quantity: 5, in_stock: true },
    { id: 5, subcategory_id: 1, name: 'Gift', slug: 'gift', price: 3, stock_quantity: 5, in_stock: true, shipping_method: 'free' },
    { id: 6, subcategory_id: 1, name: 'Hidden', slug: 'hidden', price: 3, stock_quantity: 5, in_stock: true, status: 'inactive' },
    { id: 7, subcategory_id: 1, name: 'Off', slug: 'off', price: 3, stock_quantity: 5, in_stock: false }
  ]);
  await db.seed('product_variants', [
    { id: 1, product_id: 3, name: '250 g', price: 7.35, stock_quantity: 3 },
    { id: 2, product_id: 3, name: 'Loose', price: 5, stock_quantity: null }
  ]);
  await db.seed('special_products', [{ id: 1, name: 'Thali', slug: 'thali', price: 14.5, bulk_order_limit: 5, status: 'active' }]);
  await db.seed('delivery_zones', [
    { id: 1, country: 'belgium', city: 'Gent', postal_code: '9000', delivery_fee: 2.5, conditional: 25, min_order_amount: 5, active: true },
    { id: 2, country: 'belgium', city: 'Aalst', postal_code: '9300', delivery_fee: 5, active: false }
  ]);
  await db.seed('coupons', [
    { id: 1, code: 'TEN', discount_type: 'percentage', discount_value: 10, usage_limit: 1, expiry_date: '2099-01-01' },
    { id: 2, code: 'FIXED', discount_type: 'fixed', discount_value: 500, expiry_date: '2099-01-01' },
    { id: 3, code: 'OLD', discount_type: 'fixed', discount_value: 1, expiry_date: '2020-01-01' },
    { id: 4, code: 'OFF', discount_type: 'fixed', discount_value: 1, expiry_date: '2099-01-01', status: 'inactive' }
  ]);
};

// Two bags of rice: 20.00 (with 1.13 VAT in it) + delivery 2.50 = 22.50
const TOTAL = 22.5;
const body = (over = {}) => ({
  customer_name: 'Buyer', customer_email: 'buyer@mail.test', customer_phone: '+3212345',
  address_street: 'Street 1', address_city: 'Gent', address_postal_code: '9000', address_country: 'Belgium',
  total_amount: TOTAL, items: [{ product_id: 1, quantity: 2 }], payment: { method: 'worldline' }, ...over
});
const post = (over, options = {}) => api('POST', '/api/orders', { body: body(over), ...options });
const place = async (over, options) => {
  const { status, json, text } = await post(over, options);
  if (status !== 201) throw new Error(`Order refused: ${text}`);
  return { ...json.data.order, pass: json.data.access_token, items: json.data.items, payment: json.data.payment };
};
const checkout = (order, over = {}) =>
  api('POST', '/api/worldline/hosted-checkout', { orderToken: order.pass, body: { order: { id: order.id }, ...over } });
const openPage = async (order) => (await checkout(order)).json.data.hostedCheckoutId;
const sync = (order) => api('GET', `/api/worldline/checkout-status?orderId=${order.id}`, { orderToken: order.pass });
const refund = (order) => api('POST', '/api/worldline/refund', { token: adminToken, body: { orderId: order.id } });
const setStatus = (order, status) => api('POST', `/api/orders/${order.id}/status`, { token: adminToken, body: { status } });
const runScheduler = () => api('GET', '/api/orders/email-queue/process', { headers: { 'x-cron-key': 'test-cron-key' } });
const send = async (events, { secret = WEBHOOK.secret, key = WEBHOOK.key, change = (raw) => raw } = {}) => {
  const raw = JSON.stringify(events);
  const response = await fetch(`http://127.0.0.1:${shop.port()}/api/worldline/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-GCS-KeyId': key, 'X-GCS-Signature': secret ? gateway.sign(raw, secret) : '' },
    body: change(raw)
  });
  return response.status;
};
const pay = async (order) => {
  const payment = gateway.shopperPays(await openPage(order));
  await sync(order);
  return payment;
};

const one = async (table, id, key = 'id') => (await db.rows(table)).find((row) => String(row[key]) === String(id));
const state = async (order) =>
  `${(await one('orders', order.id)).status}/${(await one('payments', order.id, 'order_id')).status}`.toLowerCase();
const stock = async (id = 1) => (await one('products', id)).stock_quantity;
const used = async (id = 1) => (await one('coupons', id)).used_count;
const emails = async (type) => (await db.rows('email_jobs')).filter((job) => job.job_type === type).length;
const sql = async (query) => (await db.ready).exec(query);
const makeOld = (order, hours) =>
  sql(`update orders set created_at = created_at - interval '${hours} hours' where id = ${order.id};
       update payments set checkout_expires_at = checkout_expires_at - interval '${hours} hours' where order_id = ${order.id};`);

module.exports = {
  ...shop, TOTAL, body, checkout, emails, fill, gateway, makeOld, one, openPage, pay, place, post, refund, runScheduler,
  send, setStatus, sql, start, state, stock, stop, sync, used
};
