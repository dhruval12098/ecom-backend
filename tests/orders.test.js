// The server decides every price, and orders, stock and coupons always change together.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { after, before, beforeEach, test } = require('node:test');
const shop = require('./helpers/shop');
const { PricingService } = require('../services/pricingService');
const { api, adminToken, db, emails, login, one, place, post, setStatus, stock, used } = shop;

before(shop.start);
after(shop.stop);
beforeEach(shop.fill);

const cash = { payment: { method: 'cod' } };
const count = async (table) => (await db.rows(table)).length;

const PRICES = [
  // [what, order, subtotal, delivery, tax, discount, total]
  ['delivery fee and shop tax', {}, 20, 2.5, 1.2, 0, 23.7],
  ['free delivery from the zone amount', { items: [{ product_id: 1, quantity: 3 }] }, 30, 0, 1.8, 0, 31.8],
  ['a category that does not count for free delivery', { items: [{ product_id: 4, quantity: 1 }] }, 30, 2.5, 1.8, 0, 34.3],
  ['only free-delivery products', { items: [{ product_id: 5, quantity: 2 }] }, 6, 0, 0.36, 0, 6.36],
  ['a product with its own tax', { items: [{ product_id: 2, quantity: 1 }] }, 80, 0, 16.8, 0, 96.8],
  ['the price of an option', { items: [{ product_id: 3, variant_id: 1, quantity: 1 }] }, 7.35, 2.5, 0.44, 0, 10.29],
  ['a percentage coupon', { coupon_code: 'ten' }, 20, 2.5, 1.08, 2, 21.58],
  ['a coupon bigger than the order', { coupon_code: 'FIXED', address_postal_code: null, address_city: null, items: [{ product_id: 1, product_type: 'special', quantity: 1 }], ...cash }, 14.5, 0, 0, 14.5, 0],
  ['a meal for pickup', { address_street: '', address_city: '', address_postal_code: '', items: [{ product_id: 1, is_special: true, quantity: 2 }] }, 29, 0, 1.74, 0, 30.74]
];
for (const [name, over, subtotal, shipping, tax, discount, total] of PRICES) {
  test(`price: ${name}`, async () => {
    const order = await place({ ...over, total_amount: total });
    assert.deepEqual(
      [order.subtotal, order.shipping_fee, order.tax_amount, order.discount_amount, order.total_amount, order.payment.amount],
      [subtotal, shipping, tax, discount, total, total]
    );
  });
}

test('price: a running sale price is used, an ended one is not', async () => {
  const sale = { product_id: 1, normal_price: 10, scheduled_price: 6, status: 'active', start_at: '2020-01-01', end_at: '2099-01-01' };
  await db.seed('scheduled_pricing', [sale]);
  assert.equal((await place({ total_amount: 15.22 })).items[0].unit_price, 6);
  await shop.sql("update scheduled_pricing set end_at = '2021-01-01'");
  assert.equal((await place()).items[0].unit_price, 10);
});

const REFUSED = [
  ['a changed total', { total_amount: 0.01 }],
  ['a missing total', { total_amount: undefined }],
  ['an invented discount', { discount_amount: 99, total_amount: 1 }],
  ['more goods than the total covers', { items: [{ product_id: 1, quantity: 2 }, { product_id: 4, quantity: 5 }] }],
  ['an unknown product', { items: [{ product_id: 99, quantity: 1 }] }],
  ['a hidden product', { items: [{ product_id: 6, quantity: 1 }] }],
  ['a product switched off', { items: [{ product_id: 7, quantity: 1 }] }],
  ['the option of another product', { items: [{ product_id: 1, variant_id: 1, quantity: 1 }] }],
  ['more than the stock', { items: [{ product_id: 1, quantity: 11 }] }],
  ['the stock split over two lines', { items: [{ product_id: 1, quantity: 6 }, { product_id: 1, quantity: 6 }] }],
  ['a negative quantity', { items: [{ product_id: 1, quantity: -2 }] }],
  ['half a product', { items: [{ product_id: 1, quantity: 0.5 }] }],
  ['no items', { items: [] }],
  ['a meal together with groceries', { items: [{ product_id: 1, quantity: 1 }, { product_id: 1, is_special: true, quantity: 1 }] }],
  ['too many of one meal', { items: [{ product_id: 1, is_special: true, quantity: 6 }] }],
  ['an address without delivery', { address_postal_code: '1000', address_city: 'Brussel' }],
  ['less than the zone minimum', { items: [{ product_id: 5, quantity: 1 }], total_amount: 3.18 }],
  ['an unknown coupon', { coupon_code: 'NOPE' }],
  ['a wildcard as coupon', { coupon_code: '%' }],
  ['an ended coupon', { coupon_code: 'OLD' }],
  ['a coupon that is off', { coupon_code: 'OFF' }],
  ['no payment method', { payment: undefined }],
  ['an invented payment method', { payment: { method: 'free' } }],
  ['no email', { customer_email: '' }],
  ['a broken email', { customer_email: 'nobody' }],
  ['no street', { address_street: '' }]
];
for (const [name, over] of REFUSED) {
  test(`refused: ${name}`, async () => {
    const { status, json } = await post(over);
    assert.ok([400, 409].includes(status), `answered ${status}`);
    assert.ok(json.error.length > 5 && !/database/i.test(json.error), json.error);
    assert.deepEqual([await count('orders'), await count('payments'), await count('email_jobs'), await stock(), await used()], [0, 0, 0, 10, 0]);
  });
}

test('a price change tells the shopper the new total', async () => {
  const { status, json } = await post({ total_amount: 20 });
  assert.deepEqual([status, json.code, json.data.total_amount], [409, 'price_changed', 23.7]);
  assert.match(json.error, /23\.70/);
});

test('meals follow their order dates, days and closing time in Belgian time', async () => {
  const order = { items: [{ product_id: 1, is_special: true, quantity: 1 }], couponCode: '', address: {} };
  const at = (time) => PricingService.priceOrder(order, new Date(time)).then(() => 'open', (error) => error.message);
  await shop.sql("update special_products set order_start_date = '2026-07-06', order_end_date = '2026-07-08', cutoff_time = '18:00', preorder_only = true");
  assert.match(await at('2026-07-05T21:59:00Z'), /not started/);
  assert.equal(await at('2026-07-05T22:01:00Z'), 'open');
  assert.equal(await at('2026-07-08T15:59:00Z'), 'open');
  assert.match(await at('2026-07-08T16:01:00Z'), /past the order-by time/);
  assert.match(await at('2026-07-08T22:01:00Z'), /closed/);
  await shop.sql("update special_products set order_start_date = null, order_end_date = null, available_days = '{Mon,Friday}'");
  assert.equal(await at('2026-07-06T10:00:00Z'), 'open');
  assert.match(await at('2026-07-07T10:00:00Z'), /not available today/);
});

test('a shopper cannot set status, payment result, owner, number, name or price', async () => {
  const order = await place({
    status: 'Confirmed', customer_id: 2, order_number: 222, order_code: 'X', reserved: false, coupon_id: 1, subtotal: 1,
    items: [{ product_id: 1, quantity: 2, product_name: 'Fake', unit_price: 0.01, total_price: 0.01 }],
    payment: { method: 'worldline', status: 'Paid', transaction_id: 'stolen', amount: 5 }
  });
  assert.deepEqual([order.status, order.coupon_id, order.reserved, order.items[0].product_name], ['Pending', null, true, 'Rice']);
  assert.ok(order.order_number !== '222' && order.order_code !== 'X');
  assert.deepEqual([order.payment.status, order.payment.transaction_id, order.payment.amount], ['Pending', null, 23.7]);
});

test('only the buyer\'s pass opens a guest order', async () => {
  const [mine, other] = [await place(), await place()];
  const read = async (id, orderToken) => (await api('GET', `/api/orders/${id}`, { orderToken })).status;
  assert.deepEqual([await read(mine.id), await read(mine.id, mine.pass), await read(other.id, mine.pass), await read(mine.id, `${mine.pass}x`)], [404, 200, 404, 404]);
});

test('a logged-in order belongs to that customer, and a shared phone does not mix people up', async () => {
  await db.seed('customers', [{ id: 1, auth_user_id: '00000000-0000-4000-8000-000000000001', email: 'a@mail.test', phone: '+321', full_name: 'Ann' }]).catch(async () => {
    await shop.sql("insert into auth.users values ('00000000-0000-4000-8000-000000000001')");
    await db.seed('customers', [{ id: 1, auth_user_id: '00000000-0000-4000-8000-000000000001', email: 'a@mail.test', phone: '+321', full_name: 'Ann' }]);
  });
  login('token-a', { id: '00000000-0000-4000-8000-000000000001', email: 'a@mail.test' });
  assert.equal((await place({ customer_email: 'other@mail.test' }, { token: 'token-a' })).customer_id, 1);
  assert.notEqual((await place({ customer_email: 'new@mail.test', customer_phone: '+321' })).customer_id, 1);
});

test('placing an order holds stock and coupon, cancelling gives both back once', async () => {
  const order = await place({ coupon_code: 'TEN', total_amount: 21.58, ...cash });
  assert.deepEqual([await stock(), await used()], [8, 1]);
  await setStatus(order, 'Confirmed');
  await setStatus(order, 'Preparing');
  assert.deepEqual([await stock(), await used()], [8, 1]);
  await setStatus(order, 'Cancelled');
  await setStatus(order, 'Cancelled');
  assert.deepEqual([await stock(), await used()], [10, 0]);
  await setStatus(order, 'Confirmed');
  assert.deepEqual([await stock(), await used()], [8, 1]);
});

test('stock follows the option, or the product when the option has no stock of its own', async () => {
  await place({ items: [{ product_id: 3, variant_id: 1, quantity: 2 }], total_amount: 18.08 });
  await place({ items: [{ product_id: 3, variant_id: 2, quantity: 2 }], total_amount: 13.1 });
  assert.deepEqual([(await one('product_variants', 1)).stock_quantity, (await one('product_variants', 2)).stock_quantity, await stock(3)], [1, null, 3]);
});

test('a meal never touches the stock of the grocery with the same number', async () => {
  const meal = await place({ items: [{ product_id: 1, is_special: true, quantity: 2 }], total_amount: 30.74 });
  assert.equal(await stock(), 10);
  await setStatus(meal, 'Cancelled');
  assert.equal(await stock(), 10);
});

test('delivered goods do not return to the shelf when the order is cancelled later', async () => {
  const order = await place(cash);
  await setStatus(order, 'Delivered');
  await setStatus(order, 'Cancelled');
  assert.equal(await stock(), 8);
});

test('the last item goes to one buyer and shows as sold out', async () => {
  const last = { items: [{ product_id: 2, quantity: 1 }], total_amount: 96.8 };
  const answers = await Promise.all([post(last), post(last), post(last)]);
  assert.deepEqual(answers.map((a) => a.status).filter((s) => s === 201).length, 1);
  assert.deepEqual([await stock(2), (await one('products', 2)).in_stock, await count('orders')], [0, false, 1]);
});

test('a one-use coupon works for one of two orders at the same moment', async () => {
  const order = { coupon_code: 'TEN', total_amount: 21.58 };
  const answers = await Promise.all([post(order), post(order)]);
  assert.equal(answers.filter((a) => a.status === 201).length, 1);
  assert.deepEqual([await used(), await count('orders')], [1, 1]);
});

test('a failure halfway leaves nothing behind', async () => {
  await shop.sql('alter table payments add constraint broken check (amount < 0)');
  try {
    assert.equal((await post({ coupon_code: 'TEN', total_amount: 21.58 })).status, 500);
  } finally {
    await shop.sql('alter table payments drop constraint broken');
  }
  assert.deepEqual([await count('orders'), await count('order_items'), await stock(), await used()], [0, 0, 10, 0]);
});

test('the same request sent twice makes one order', async () => {
  const request_id = randomUUID();
  const [a, b] = await Promise.all([post({ request_id }), post({ request_id })]);
  const c = await post({ request_id });
  assert.deepEqual([a.status, b.status, c.status], [201, 201, 201]);
  assert.equal(new Set([a, b, c].map((r) => r.json.data.order.id)).size, 1);
  assert.deepEqual([await count('orders'), await stock(), await emails('owner')], [1, 8, 1]);
  await setStatus(a.json.data.order, 'Cancelled');
  assert.equal((await post({ request_id })).status, 409);
  await place({ request_id: randomUUID() });
});

test('reading old orders never cancels them', async () => {
  const [card, cod] = [await place(), await place(cash)];
  for (const order of [card, cod]) await shop.makeOld(order, 48);
  await api('GET', '/api/orders', { token: adminToken });
  await api('GET', `/api/orders/${card.id}`, { token: adminToken });
  assert.deepEqual([await shop.state(card), await shop.state(cod)], ['pending/pending', 'pending/pending']);
});

test('emails: one of each for a new, confirmed and cancelled order', async () => {
  const order = await place(cash);
  assert.deepEqual([await emails('status_update'), await emails('owner')], [1, 1]);
  const { json } = await setStatus(order, 'Confirmed');
  assert.deepEqual(json.data.email_delivery.map((e) => [e.type, e.queued]), [['status_update', true], ['order_confirmation', true]]);
  await setStatus(order, 'Confirmed');
  await setStatus(order, 'Cancelled');
  assert.deepEqual([await emails('status_update'), await emails('order_confirmation'), await emails('order_cancellation')], [3, 1, 1]);
});

test('an unknown status or order is refused', async () => {
  const order = await place();
  assert.equal((await setStatus(order, 'Paid')).status, 400);
  assert.equal((await setStatus({ id: 999 }, 'Confirmed')).status, 404);
});

test('cash orders: marked paid once, and deleting an open one gives stock back', async () => {
  const [order, card] = [await place(cash), await place()];
  const mark = () => api('POST', `/api/payments/${order.id}/mark-paid-cod`, { token: adminToken });
  await Promise.all([mark(), mark()]);
  assert.deepEqual([await shop.state(order), await emails('order_confirmation')], ['pending/paid', 1]);
  const remove = ({ id }) => api('DELETE', `/api/orders/${id}`, { token: adminToken });
  assert.deepEqual([(await remove(order)).status, (await remove(card)).status, (await remove(order)).status], [200, 409, 404]);
  assert.deepEqual([await count('orders'), await stock()], [1, 8]);
});

test('the browser keys cannot call the order functions', async () => {
  const pg = await db.ready;
  const { rows } = await pg.query(`select p.proname, r.rolname from pg_proc p cross join pg_roles r
    where p.pronamespace = 'public'::regnamespace and r.rolname in ('anon', 'authenticated') and has_function_privilege(r.oid, p.oid, 'execute')`);
  assert.deepEqual(rows, []);
});
