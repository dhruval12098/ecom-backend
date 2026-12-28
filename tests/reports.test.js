process.env.TEST_DB = 'postgres';
const http = require('http');
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');
const { fetchRows } = require('../utils/fetchRows');
const { startOfShopDay } = require('../utils/shopDay');

const { adminToken: token, api } = shop;
before(shop.start);
after(shop.stop);
beforeEach(shop.fill);

test('a day starts at midnight in Belgium, in winter, in summer and when the clock changes', () => {
  assert.equal(startOfShopDay('2026-01-15'), '2026-01-14T23:00:00.000Z');
  assert.equal(startOfShopDay('2026-07-15'), '2026-07-14T22:00:00.000Z');
  assert.equal(startOfShopDay('2026-03-29'), '2026-03-28T23:00:00.000Z');
  assert.equal(startOfShopDay('2026-03-29', 1), '2026-03-29T22:00:00.000Z');
  assert.equal(startOfShopDay('2026-10-25', 1), '2026-10-25T23:00:00.000Z');
  assert.equal(startOfShopDay('nonsense'), null);
  assert.equal(startOfShopDay('2026-99-99'), null);
});

const report = async (query) => (await api('GET', `/api/reports/orders?${query}`, { token })).json.data;

test('an order just after midnight belongs to the new day', async () => {
  const order = await shop.place({});
  await shop.sql(`update orders set created_at = '2026-06-30T22:30:00Z' where id = ${order.id}`);
  assert.equal((await report('from=2026-07-01&to=2026-07-01')).length, 1);
  assert.equal((await report('from=2026-06-30&to=2026-06-30')).length, 0);
  assert.equal((await report('from=2026-06-01&to=2026-07-31&status=pending')).length, 1);
  assert.equal((await report('from=2026-06-01&to=2026-07-31&status=delivered')).length, 0);
});

test('every item has the VAT rate it was sold with; a meal never takes the rate of a product with the same number', async () => {
  await shop.sql('update products set tax_percent = 21 where id = 1');
  await shop.sql('update store_settings set tax_rate = 12');
  await shop.sql(`insert into orders (id, order_number, status, customer_name, customer_email, customer_phone, address_street, address_country, subtotal, total_amount)
      values (900, 'R-900', 'Delivered', 'A', 'a@mail.test', '+32', 'Street 1', 'Belgium', 10, 10);
    insert into order_items (order_id, product_id, product_type, product_name, unit_price, quantity, total_price)
    values (900, 1, 'normal', 'Rice', 1, 1, 1), (900, 1, 'special', 'Thali', 1, 1, 1), (900, 3, 'normal', 'Tea', 1, 1, 1)`);
  const [order] = await report('status=delivered');
  assert.deepEqual(order.items.map((item) => Number(item.tax_percent)), [21, 12, 12]);
});

test('lists longer than 1000 rows are complete', async () => {
  const rows = Array.from({ length: 2300 }, (_, id) => ({ id }));
  const asked = [];
  const server = http.createServer((req, res) => {
    const { searchParams } = new URL(req.url, 'http://x');
    asked.push(req.url);
    const from = Number(searchParams.get('offset') || 0);
    res.end(JSON.stringify(rows.slice(from, from + Math.min(1000, Number(searchParams.get('limit') || 1000)))));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/rest/v1/orders?select=*`;
  assert.deepEqual(await (await fetchRows(base)).json(), rows);
  assert.equal(asked.length, 3);
  assert.equal((await (await fetchRows(`${base}&limit=1000`)).json()).length, 1000);
  assert.equal(asked.length, 4);
  server.close();
});

const orderPage = async (query) => (await api('GET', `/api/orders?${query}`, { token })).json;
const makeOrders = (count) => shop.sql(`
  insert into orders (id, order_number, status, customer_name, customer_email, customer_phone, address_street, address_country, subtotal, total_amount, created_at)
  select 1000 + n, 'N-' || n, case when n % 5 = 0 then 'Delivered' else 'Pending' end, case when n = 7 then '50% Off_Club' else 'Buyer ' || n end,
    'b' || n || '@mail.test', '+32', 'Street 1', 'Belgium', n, n, now() - make_interval(mins => n)
  from generate_series(1, ${count}) n;
  insert into payments (order_id, method, status, amount) select 1000 + n, case when n % 2 = 0 then 'cod' else 'worldline' end, 'Pending', n from generate_series(1, ${count}) n;
  insert into order_items (order_id, product_id, product_type, product_name, unit_price, quantity, total_price)
  select 1000 + n, 1, 'normal', case when n % 3 = 0 then 'Tea' else 'Rice' end, 1, 2, n from generate_series(1, ${count}) n`);

test('the order list comes in pages, newest first, and can be searched and filtered', async () => {
  await makeOrders(1500);
  const first = await orderPage('page=1&pageSize=10');
  assert.equal(first.total, 1500);
  assert.deepEqual(first.data.map((order) => order.order_number), Array.from({ length: 10 }, (_, n) => `N-${n + 1}`));
  assert.equal(first.data[1].payment_method, 'cod');
  assert.equal((await orderPage('page=150&pageSize=10')).data.at(-1).order_number, 'N-1500');
  assert.deepEqual((await orderPage('page=151')).data, []);
  assert.equal((await orderPage('page=1&method=cod')).total, 750);
  assert.equal((await orderPage('page=1&status=delivered')).total, 300);
  assert.deepEqual((await orderPage('page=1&search=n-1500')).data.map((order) => order.id), [2500]);
  assert.equal((await orderPage(`page=1&search=${encodeURIComponent('50% off_')}`)).total, 1, 'signs with a meaning in the database are plain text');
  assert.equal((await orderPage('page=1&search=nobody')).total, 0);
  assert.equal((await orderPage('page=1&pageSize=5000')).data.length, 100);
  assert.equal((await api('GET', '/api/orders?page=-1', { token })).status, 400);
  assert.equal((await orderPage('status=Pending')).data.length, 1200, 'the full list still works with a long list');
});

test('the menu asks only for the number of new orders', async () => {
  await makeOrders(20);
  const countSince = async (since) => (await api('GET', `/api/orders/new-count?since=${since}`, { token }));
  assert.equal((await countSince(Date.now() - 5.5 * 60000)).json.data.count, 5);
  assert.equal((await countSince(Date.now() + 60000)).json.data.count, 0);
  assert.equal((await countSince('nonsense')).status, 400);
  assert.equal((await api('GET', '/api/orders/new-count?since=1')).status, 401);
});

test('the dashboard gets this month and the one before, and the best sellers', async () => {
  await makeOrders(9);
  await shop.sql("update orders set created_at = now() - interval '100 days' where id = 1009");
  const { data } = (await api('GET', '/api/reports/dashboard', { token })).json;
  assert.equal(data.orders.length, 8);
  assert.deepEqual(Object.keys(data.orders[0]).sort(), ['created_at', 'customer', 'status', 'total_amount']);
  assert.deepEqual(data.best_sellers.map(({ name, sales, revenue }) => [name, Number(sales), Number(revenue)]), [['Rice', 12, 27], ['Tea', 6, 18]]);
  assert.equal((await api('GET', '/api/reports/dashboard')).status, 401);
});

test('a payment tells whose order it is', async () => {
  await makeOrders(3);
  const { data } = (await api('GET', '/api/payments', { token })).json;
  assert.deepEqual(data.map((payment) => payment.customer_name).sort(), ['Buyer 1', 'Buyer 2', 'Buyer 3']);
});
