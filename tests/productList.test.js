process.env.TEST_DB = 'postgres';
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

const list = async () => (await api('GET', '/api/products/list', { token })).json.data;
const setStatus = (ids, status) => api('POST', '/api/products/status', { token, body: { ids, status } });
const statusOf = async (id) => (await db.rows('products')).find((product) => product.id === id).status;

test('the list gives every product with its own stock or the stock of its choices, and stays small', async () => {
  const [products, choices, rows] = [await db.rows('products'), await db.rows('product_variants'), await list()];
  assert.equal(rows.length, products.length);
  for (const product of products) {
    const own = choices.filter((choice) => choice.product_id === product.id);
    const row = rows.find(({ id }) => id === product.id);
    assert.equal(row.variants, own.length);
    assert.equal(row.stock, own.length ? own.reduce((sum, choice) => sum + Number(choice.stock_quantity || 0), 0) : Number(product.stock_quantity || 0));
    assert.equal('description' in row, false);
  }
});

test('more than 1000 products are all in the list', async () => {
  await shop.sql("insert into products (id, name, slug, price, subcategory_id) select n, 'P' || n, 'p-' || n, 1, 1 from generate_series(5000, 6100) n");
  const ids = (await list()).map(({ id }) => id);
  assert.equal(new Set(ids).size, (await db.rows('products')).length);
  assert.equal(ids.length, new Set(ids).size);
});

test('several products are published and made a draft at once, and nothing else changes', async () => {
  const before = await db.rows('products');
  assert.deepEqual((await setStatus([1, 3], 'inactive')).json.data.changed.sort(), [1, 3]);
  for (const id of [1, 3]) assert.equal(await statusOf(id), 'inactive');
  assert.equal((await api('GET', '/api/products/1')).status, 404);
  assert.equal((await api('GET', '/api/products/1', { token })).status, 200);

  const { json } = await setStatus([1, 3], 'active');
  assert.deepEqual([json.data.changed.sort(), json.data.withoutPrice], [[1, 3], []]);
  assert.equal((await api('GET', '/api/products/1')).status, 200);
  const clean = (rows) => rows.map(({ updated_at: _, ...row }) => row).sort((a, b) => a.id - b.id);
  assert.deepEqual(clean(await db.rows('products')), clean(before));
});

test('a product without a price stays a draft, the others are published', async () => {
  await shop.sql("insert into products (id, name, slug, price, status, subcategory_id) values (900, 'No price', 'no-price', 0, 'inactive', 1), (901, 'Ready', 'ready', 2, 'inactive', 1)");
  const { json } = await setStatus([900, 901], 'active');
  assert.deepEqual(json.data.changed, [901]);
  assert.deepEqual(json.data.withoutPrice, [{ id: 900, name: 'No price' }]);
  assert.equal(await statusOf(900), 'inactive');
});

test('publishing in a hidden category is told', async () => {
  await shop.sql("update categories set status = 'inactive' where id = (select category_id from subcategories where id = (select subcategory_id from products where id = 1))");
  assert.equal((await setStatus([1], 'active')).json.data.hiddenCategories.length, 1);
});

test('wrong requests and visitors are refused', async () => {
  for (const [ids, status] of [[[], 'active'], [['x'], 'active'], [[1], 'gone'], [undefined, 'active'], [Array.from({ length: 201 }, (_, n) => n + 1), 'active']]) {
    assert.equal((await setStatus(ids, status)).status, 400);
  }
  assert.equal((await api('POST', '/api/products/status', { body: { ids: [1], status: 'inactive' } })).status, 401);
  assert.equal((await api('GET', '/api/products/list')).status, 401);
  assert.equal((await api('GET', '/api/categories/tree')).status, 401);
});

test('a draft is not found by its web address either', async () => {
  await setStatus([1], 'inactive');
  const { slug } = (await db.rows('products')).find(({ id }) => id === 1);
  assert.equal((await api('GET', `/api/products/slug/${slug}`)).status, 404);
  assert.equal((await api('GET', `/api/products/slug/${slug}`, { token })).status, 200);
});

test('saving a product keeps what the form does not send', async () => {
  await shop.sql("update products set weight = '500 g', origin = 'India', rating = 4.5, reviews = 7 where id = 1");
  const product = (await db.rows('products')).find(({ id }) => id === 1);
  const body = { subcategoryId: product.subcategory_id, name: 'New name', slug: product.slug, price: 3 };
  assert.equal((await api('PUT', '/api/products/1', { token, body })).status, 200);
  const saved = (await db.rows('products')).find(({ id }) => id === 1);
  assert.deepEqual([saved.name, saved.weight, saved.origin, Number(saved.rating), Number(saved.reviews)], ['New name', '500 g', 'India', 4.5, 7]);
  await api('PUT', '/api/products/1', { token, body: { ...body, weight: '' } });
  assert.equal((await db.rows('products')).find(({ id }) => id === 1).weight, null);
});

test('the category tree has the hidden and empty ones, and no products', async () => {
  await db.seed('categories', [{ id: 9, name: 'Empty', slug: 'empty', status: 'inactive' }]);
  const { json } = await api('GET', '/api/categories/tree', { token });
  assert.ok(json.data.some(({ name }) => name === 'Empty'));
  assert.ok(json.data.some(({ subcategories }) => subcategories.length > 0));
  assert.doesNotMatch(JSON.stringify(json.data), /"products"/);
});

test('several products get the same stock at once, with their variants, and the others keep theirs', async () => {
  const [products, choices] = [await db.rows('products'), await db.rows('product_variants')];
  const ids = [...new Set([choices[0].product_id, products.find(({ id }) => !choices.some((choice) => choice.product_id === id)).id])];
  const setStock = (body) => api('POST', '/api/inventory/bulk', { token, body });
  assert.deepEqual((await setStock({ ids, stock: 10 })).json.data.changed.sort(), [...ids].sort());
  for (const now of await db.rows('products')) {
    const old = products.find(({ id }) => id === now.id);
    assert.equal(now.stock_quantity, ids.includes(now.id) ? 10 : old.stock_quantity);
    assert.equal(now.in_stock, ids.includes(now.id) ? true : old.in_stock);
  }
  for (const now of await db.rows('product_variants')) {
    assert.equal(now.stock_quantity, ids.includes(now.product_id) ? 10 : choices.find(({ id }) => id === now.id).stock_quantity);
  }
  await setStock({ ids: [ids[0]], stock: 0 });
  assert.equal((await db.rows('products')).find(({ id }) => id === ids[0]).in_stock, false);

  for (const body of [{ ids, stock: -1 }, { ids, stock: 1.5 }, { ids, stock: '10' }, { ids }, { ids: [], stock: 1 }, { ids: ['x'], stock: 1 }]) assert.equal((await setStock(body)).status, 400);
  assert.equal((await api('POST', '/api/inventory/bulk', { body: { ids, stock: 5 } })).status, 401);
});
