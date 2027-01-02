process.env.TEST_DB = 'postgres';
process.env.CATALOG_CACHE_SECONDS = '60';
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');
const { forgetCatalog } = require('../middleware/catalogCache');

const { adminToken: token, api, db } = shop;
before(shop.start);
after(shop.stop);
beforeEach(async () => {
  forgetCatalog();
  await shop.fill();
});

const names = async (options) => JSON.stringify((await api('GET', '/api/categories', options)).json.data);
const rename = (name) => shop.sql(`update products set name = '${name}' where id = 1`);
const headers = (path, options = {}) => fetch(`http://127.0.0.1:${shop.port()}${path}`, options).then((response) => response.headers.get('cache-control'));

test('visitors share an answer for a moment, an admin always sees the newest', async () => {
  assert.match(await names(), /"Rice"/);
  await rename('Basmati');
  assert.doesNotMatch(await names(), /Basmati/);
  assert.match(await names({ token }), /Basmati/);
});

test('saving in the admin refreshes the shop at once', async () => {
  await names();
  await rename('Basmati');
  const { status } = await api('PUT', '/api/categories/1', { token, body: { name: 'Food' } });
  assert.equal(status, 200);
  assert.match(await names(), /Basmati/);
});

test('visitors who ask at the same moment all get the answer', async () => {
  const answers = await Promise.all(Array.from({ length: 40 }, () => names()));
  assert.equal(new Set(answers).size, 1);
});

test('an error is not kept', async () => {
  assert.equal((await api('GET', '/api/products/999')).status >= 400, true);
  await shop.sql("insert into products (id, name, slug, price, subcategory_id) values (999, 'New', 'new', 1, 1)");
  assert.equal((await api('GET', '/api/products/999')).status, 200);
});

test('only catalogue data may be kept by the network', async () => {
  assert.match(await headers('/api/categories'), /s-maxage/);
  assert.doesNotMatch(String(await headers('/api/health')), /s-maxage/);
  assert.equal(await headers('/api/orders', { headers: { Authorization: `Bearer ${token}` } }), 'no-store');
  assert.doesNotMatch(String(await headers('/api/settings', { headers: { Authorization: `Bearer ${token}` } })), /s-maxage/);
});

test('visitors cannot ask for hidden products', async () => {
  const { json } = await api('GET', '/api/categories?includeInactive=true&includeEmpty=true');
  assert.doesNotMatch(JSON.stringify(json.data), /"Hidden"/);
});

test('the menu shows the same categories as the shop, without secrets', async () => {
  await db.seed('categories', [{ id: 9, name: 'Empty', slug: 'empty' }, { id: 10, name: 'Closed', slug: 'closed', status: 'inactive' }]);
  const { json } = await api('GET', '/api/menu');
  const slugs = (list) => list.map((category) => [category.slug, category.subcategories.map((sub) => sub.slug)]);
  assert.deepEqual(slugs(json.data.categories), slugs((await api('GET', '/api/categories')).json.data));
  assert.equal('smtp_password' in json.data.settings, false);
});

test('one request gives every running price plan', async () => {
  const plan = { product_type: 'normal', status: 'active', normal_price: 10, scheduled_price: 8, start_at: '2020-01-01', end_at: '2099-01-01' };
  await db.seed('scheduled_pricing', [
    { ...plan, product_id: 1 }, { ...plan, product_id: 2, start_at: '2098-01-01' }, { ...plan, product_id: 3, end_at: '2021-01-01' },
    { ...plan, product_id: 4, status: 'paused' }
  ]);
  const { json } = await api('GET', '/api/scheduled-pricing/active-all');
  assert.deepEqual(json.data.map((item) => item.product_id), [1]);
});

test('the stock page gets everything in one request', async () => {
  await shop.place({});
  const { json } = await api('GET', '/api/products/stock', { token });
  const items = await db.rows('order_items');
  const rice = json.data.find((product) => product.id === 1);
  assert.equal(rice.reserved, items.filter((item) => item.product_id === 1).reduce((sum, item) => sum + item.quantity, 0));
  assert.deepEqual(json.data.find((product) => product.id === 3).variants.map((choice) => choice.name), ['250 g', 'Loose']);
  assert.equal((await api('GET', '/api/products/stock')).status, 401);
});

test('the list for cards and search leaves out the long texts and extra pictures, and nothing else', async () => {
  const all = (await api('GET', '/api/categories')).json.data;
  const cards = (await api('GET', '/api/categories?for=cards')).json.data;
  const flat = (list) => list.flatMap((category) => category.subcategories.flatMap((sub) => sub.products));
  assert.equal(flat(cards).length, flat(all).length);
  for (const [index, product] of flat(all).entries()) {
    const { description, imageGallery, origin, shippingMethod, ...rest } = product;
    assert.deepEqual(flat(cards)[index], rest);
  }
});
