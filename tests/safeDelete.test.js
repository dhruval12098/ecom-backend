// Deleting in the catalogue: nothing disappears by accident, and a deleted product can be put back complete.
process.env.TEST_DB = 'postgres';
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');

const { adminToken: token, api, db } = shop;
before(shop.start);
after(shop.stop);
beforeEach(shop.fill);

const CHILDREN = ['product_variants', 'product_images', 'product_reviews', 'scheduled_pricing'];
const byId = (rows) => [...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)));
const snapshot = async () => Object.fromEntries(await Promise.all(['products', ...CHILDREN].map(async (name) => [name, byId(await db.rows(name))])));
const bin = async () => (await api('GET', '/api/deleted-products', { token })).json.data;
const restore = (id) => api('POST', `/api/deleted-products/${id}/restore`, { token });
const picture = 'products/main/1-tea.jpg';

test('a category or subcategory with products cannot be deleted, and nothing is lost', async () => {
  const start = await snapshot();
  for (const path of ['/api/categories/1', '/api/subcategories/1']) {
    const { status, json } = await api('DELETE', path, { token });
    assert.equal(status, 409);
    assert.match(json.error, /still products/);
  }
  assert.deepEqual(await snapshot(), start);
  assert.equal((await db.rows('subcategories')).length, 2);
});

test('an empty category can still be deleted, with its empty subcategories', async () => {
  await shop.sql("insert into categories (id, name, slug) values (50, 'Old', 'old'); insert into subcategories (id, category_id, name, slug) values (50, 50, 'Older', 'older')");
  assert.equal((await api('DELETE', '/api/categories/50', { token })).status, 200);
  assert.ok(!(await db.rows('subcategories')).some((row) => row.id === 50));
});

test('a deleted product comes back complete, with the same number', async () => {
  const order = await shop.place({});
  const [item] = (await db.rows('order_items')).filter((row) => Number(row.order_id) === Number(order.id));
  await shop.sql(`update products set image_url = 'https://x.test/ecommerce/${picture}', main_variant_id = 1 where id = 3;
    insert into product_images (product_id, image_url, sort_order) values (3, 'https://x.test/ecommerce/products/gallery/2.jpg', 1), (3, 'https://x.test/ecommerce/products/gallery/3.jpg', 2);
    insert into product_reviews (product_id, order_id, order_item_id, rating, review_text) values (3, ${order.id}, ${item.id}, 5, 'Good');
    insert into scheduled_pricing (product_id, normal_price, scheduled_price, start_at, end_at) values (3, 4, 3, now(), now() + interval '1 day')`);
  const start = await snapshot();
  assert.equal((await api('DELETE', '/api/products/3', { token })).status, 200);
  assert.ok(!(await db.rows('products')).some((row) => row.id === 3));
  const [kept] = await bin();
  assert.deepEqual([kept.name, kept.kind, kept.pictures.length, kept.content], ['Tea', 'product', 3, undefined]);
  assert.equal((await restore(kept.id)).status, 200);
  assert.deepEqual(await snapshot(), start);
  assert.deepEqual(await bin(), []);
  assert.equal((await restore(kept.id)).status, 409);
});

test('the pictures of a deleted product stay, and cannot be cleaned up while it can be put back', async () => {
  db.files.set(picture, '2026-01-01T00:00:00Z');
  await shop.sql(`update products set image_url = 'https://x.test/ecommerce/${picture}' where id = 3`);
  await api('DELETE', '/api/products/3', { token });
  assert.ok(db.files.has(picture));
  assert.equal((await api('DELETE', '/api/storage', { token, body: { paths: [picture] } })).status, 409);
  assert.ok(db.files.has(picture));
});

test('a deleted meal comes back too', async () => {
  const start = byId(await db.rows('special_products'));
  assert.equal((await api('DELETE', `/api/special-products/${start[0].id}`, { token })).status, 200);
  const [kept] = await bin();
  assert.equal(kept.kind, 'special');
  assert.equal((await restore(kept.id)).status, 200);
  assert.deepEqual(byId(await db.rows('special_products')), start);
});

test('putting back is refused when a new product took its place, and the bin keeps it', async () => {
  await api('DELETE', '/api/products/3', { token });
  await shop.sql("insert into products (id, subcategory_id, name, slug, price) values (90, 1, 'Tea', 'tea', 4)");
  const [kept] = await bin();
  const { status, json } = await restore(kept.id);
  assert.equal(status, 409);
  assert.match(json.error, /already a product/);
  assert.equal((await bin()).length, 1);
});

test('only an admin sees the bin or puts something back', async () => {
  assert.equal((await api('GET', '/api/deleted-products')).status, 401);
  assert.equal((await api('POST', '/api/deleted-products/1/restore')).status, 401);
});
