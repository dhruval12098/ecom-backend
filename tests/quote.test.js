process.env.TEST_DB = 'postgres';
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');

const { api, place, sql, mails } = shop;
const GENT = { address_country: 'Belgium', address_city: 'Gent', address_postal_code: '9000' };
before(shop.start);
after(shop.stop);
beforeEach(shop.fill);

const quote = async (body) => {
  const { status, json, text } = await api('POST', '/api/orders/quote', { body });
  assert.equal(status, 200, text);
  return json.data;
};
const rice = (quantity) => ({ product_id: 1, quantity });
const codes = (data) => data.problems.map((problem) => problem.code);

test('the overview and the placed order have the same sums', async () => {
  const items = [rice(2), { product_id: 2, quantity: 1 }, { product_id: 3, variant_id: 1, quantity: 1 }];
  const shown = await quote({ items, coupon_code: 'TEN', address: GENT });
  assert.deepEqual(shown.problems, []);
  assert.deepEqual(shown.coupon, { code: 'TEN' });
  assert.deepEqual(shown.taxes.map((tax) => tax.rate), [6, 21]);
  const order = await place({ items, coupon_code: 'TEN', total_amount: shown.totals.total_amount });
  for (const [field, amount] of Object.entries(shown.totals)) assert.equal(Number(order[field]), amount, field);
});

test('delivery is only known with an address; it tells what is missing', async () => {
  const unknown = await quote({ items: [rice(2)] });
  assert.equal(unknown.delivery, null);
  assert.deepEqual([unknown.totals.shipping_fee, unknown.totals.total_amount], [0, 21.2]);

  const near = await quote({ items: [rice(2)], address: { address_postal_code: '9000' } });
  assert.deepEqual(near.delivery, { allowed: true, free_from: 25, missing_for_free: 5, minimum: 5, missing_for_minimum: 0, not_counted: [] });
  assert.equal(near.totals.shipping_fee, 2.5);
  const free = await quote({ items: [rice(3)], address: GENT });
  assert.deepEqual([free.totals.shipping_fee, free.delivery.missing_for_free], [0, null]);

  const far = await quote({ items: [rice(2)], address: { ...GENT, address_city: 'Aalst', address_postal_code: '9300' } });
  assert.deepEqual([far.delivery.allowed, codes(far)], [false, ['delivery']]);

  const otherCountry = await quote({ items: [rice(2)], address: { ...GENT, address_country: 'France' } });
  assert.deepEqual([otherCountry.delivery.allowed, codes(otherCountry)], [false, ['delivery']]);

  await sql('update delivery_zones set active = false');
  const open = await quote({ items: [rice(2)], address: GENT });
  assert.deepEqual([open.delivery.allowed, open.totals.shipping_fee, codes(open)], [true, 0, []]);
});

test('a category without free delivery is named and not counted', async () => {
  const data = await quote({ items: [{ product_id: 4, quantity: 1 }], address: GENT });
  assert.deepEqual([data.delivery.not_counted, data.delivery.missing_for_free, data.totals.shipping_fee], [['Heavy'], 25, 2.5]);
});

test('below the minimum', async () => {
  const data = await quote({ items: [{ product_id: 3, variant_id: null, quantity: 1 }], address: GENT });
  assert.deepEqual([codes(data), data.delivery.missing_for_minimum], [['minimum'], 1]);
});

test('sold-out and removed products are shown but not counted', async () => {
  const data = await quote({ items: [rice(1), { product_id: 7, quantity: 1 }, { product_id: 6, quantity: 1 }, { product_id: 999, quantity: 1 }] });
  assert.deepEqual(data.items.map((item) => item.available), [true, false, false, false]);
  assert.deepEqual(codes(data), ['stock', 'unavailable', 'unavailable']);
  assert.equal(data.totals.subtotal, 10);
});

test('more than the stock: tells the most', async () => {
  const data = await quote({ items: [rice(11)] });
  assert.deepEqual([data.items[0].most, data.items[0].problem, codes(data)], [10, 'Only 10 of Rice available.', ['stock']]);
});

test('meals: pick up, no delivery, limit; and never together with groceries', async () => {
  await sql(`insert into scheduled_pricing (special_product_id, product_type, normal_price, scheduled_price, start_at, end_at, status)
    values (1, 'special', 14.50, 12, now() - interval '1 hour', now() + interval '1 hour', 'active')`);
  const meal = { product_id: 1, product_type: 'special', quantity: 6 };
  const data = await quote({ items: [meal], address: GENT });
  assert.deepEqual([data.is_pickup, data.delivery, data.items[0].most, codes(data)], [true, null, 5, ['unavailable']]);
  const mixed = await quote({ items: [{ ...meal, quantity: 1 }, rice(1)], address: GENT });
  assert.deepEqual([mixed.is_mixed, mixed.delivery, codes(mixed)], [true, null, ['mixed']]);
  assert.deepEqual(mixed.items.map(({ unit_price }) => unit_price), [12, 10]);
});

test('a wrong coupon gives the reason and the full price', async () => {
  for (const [code, message] of [['NOPE', 'Coupon not found'], ['OLD', 'Coupon expired'], ['OFF', 'Coupon is not active']]) {
    const data = await quote({ items: [rice(2)], coupon_code: code });
    assert.deepEqual([data.problems, data.coupon, data.totals.discount_amount], [[{ message, code: 'coupon' }], null, 0]);
  }
});

test('a quote reads schedules and delivery once and keeps existing price selection', async (t) => {
  await sql(`insert into scheduled_pricing (product_id, variant_id, product_type, normal_price, scheduled_price, start_at, end_at, status)
    values
      (1, null, null, 10, 8, now() - interval '1 hour', now() + interval '1 hour', 'active'),
      (1, null, 'normal', 10, 7, now() - interval '2 hours', now() + interval '1 hour', 'active'),
      (1, null, 'normal', 10, 6, now() + interval '1 hour', now() + interval '2 hours', 'active'),
      (3, 1, 'normal', 7.35, 6.50, now() - interval '1 hour', now() + interval '1 hour', 'active'),
      (3, 2, 'normal', 5, 4.75, now() - interval '30 minutes', now() + interval '1 hour', 'active')`);
  const query = t.mock.method(await shop.db.ready, 'query');
  const items = [rice(1), { product_id: 3, variant_id: 1, quantity: 1 }, { product_id: 3, quantity: 1 }];
  const shown = await quote({ items, address: GENT });
  assert.deepEqual(shown.problems, []);
  assert.deepEqual(shown.items.map(({ unit_price, normal_price }) => [unit_price, normal_price]), [[8, 10], [6.5, 7.35], [4.75, 5]]);
  for (const table of ['scheduled_pricing', 'delivery_zones']) {
    const reads = query.mock.calls.filter(({ arguments: [statement] }) => statement.includes(`from "${table}"`));
    assert.equal(reads.length, 1, table);
  }
});

test('nonsense is refused, not a crash', async () => {
  for (const body of [{}, { items: [] }, { items: [{ product_id: 'x', quantity: 1 }] }, { items: [rice(0)] }, { items: [rice(1.5)] }]) {
    assert.equal((await api('POST', '/api/orders/quote', { body })).status, 400);
  }
});

test('delivery instructions, company, VAT number and marketing choice reach the shop', async () => {
  await sql("update store_settings set smtp_host = 'mail.test', smtp_port = 25, smtp_email = 'shop@mail.test', smtp_password = 'x'");
  const order = await place({ delivery_notes: 'Leave at <b>door</b>', company_name: 'Tea bv', vat_number: 'BE0123', marketing_consent: true });
  assert.deepEqual([order.delivery_notes, order.company_name, order.vat_number, order.marketing_consent], ['Leave at <b>door</b>', 'Tea bv', 'BE0123', true]);
  await shop.runScheduler();
  const mail = mails.find(({ subject }) => /^New order/.test(subject));
  assert.match(mail.html, /Leave at &lt;b&gt;door/);
  assert.match(mail.html, /BE0123/);
  assert.equal((await place()).marketing_consent, false);
  assert.equal((await shop.post({ delivery_notes: 'x'.repeat(1001) })).status, 400);
});
