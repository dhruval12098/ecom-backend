// What a visitor or a mistyped address can do on the open routes.
const test = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');

const { adminToken: token, api, db, place, sql } = shop;
test.before(shop.start);
test.beforeEach(shop.fill);
test.after(shop.stop);

const error = ({ status, json }) => [status, json?.error];

test('only a whole number in the address reaches a row', async () => {
  const before = (await db.rows('products')).length;
  for (const id of ['1%20or%201=1', '1abc', '1.9', '-1', '1,2', '0x1', '%201']) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      assert.notEqual((await api(method, `/api/products/${id}`, { token, body: method === 'PUT' ? { name: 'X', slug: 'x', price: 1, subcategoryId: 1 } : undefined })).status, 200, `${method} ${id}`);
    }
  }
  assert.equal((await db.rows('products')).length, before);
});

test('switched off meals, drafts and unpublished questions are for the admin only', async () => {
  await sql("update special_products set status = 'inactive'; insert into faqs (question, answer, is_published) values ('Draft?', 'Not ready', false)");
  const count = async (path, pass) => (await api('GET', path, { token: pass })).json.data.length;
  assert.deepEqual([await count('/api/special-products'), await count('/api/special-products', token)], [0, 1]);
  assert.deepEqual([await count('/api/faqs'), await count('/api/faqs', token)], [0, 1]);
  assert.deepEqual([(await api('GET', '/api/special-products/1')).status, (await api('GET', '/api/special-products/1', { token })).status], [404, 200]);
  assert.deepEqual([(await api('GET', '/api/products/6/variants')).status, (await api('GET', '/api/products/6/variants', { token })).status], [404, 200]);
  assert.equal(await count('/api/products/3/variants'), 2);
});

test('messages and reviews: a real email address and a normal length', async () => {
  const ask = { name: 'Asha', email: 'asha@shop.test', subject: 'Rice', message: 'Is it fresh?' };
  const send = (change) => api('POST', '/api/contact/messages', { body: { ...ask, ...change } });
  assert.equal((await send()).status, 201);
  assert.deepEqual(error(await send({ email: 'no-address' })), [400, 'Please enter a valid email address']);
  assert.deepEqual(error(await send({ message: 'x'.repeat(5001) })), [400, 'The message is too long (at most 5000 characters)']);
  assert.equal((await db.rows('contact_messages')).length, 1);
  assert.equal((await api('POST', '/api/support/tickets', { body: { message: 'x'.repeat(5001), guest_email: 'a@b.test' } })).status, 400);

  const order = await place({ payment: { method: 'cod' } });
  const review = (text) => api('POST', '/api/product-reviews', { orderToken: order.pass, body: { order_id: order.id, order_item_id: order.items[0].id, rating: 5, review_text: text } });
  assert.equal((await review('x'.repeat(3001))).status, 400);
  assert.equal((await review('Good rice')).status, 201);
});

test('a link can be a page or a web address, never a script', async () => {
  const save = (buttonLink) => api('POST', '/api/hero-slides', { token, body: { imageUrl: 'https://x.test/a.webp', buttonLink } });
  for (const link of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x']) assert.equal((await save(link)).status, 400, link);
  for (const link of ['/rice', 'rice-and-grains', 'https://x.test/a?b=c:d', 'mailto:a@b.test', 'tel:+3291234567', '#top', null]) assert.equal((await save(link)).status, 201, String(link));
});
