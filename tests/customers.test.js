process.env.TEST_DB = 'postgres';
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const shop = require('./helpers/shop');

const { api, db, login, place, sql } = shop;
const ID = '00000000-0000-4000-8000-0000000000aa';
before(shop.start);
after(shop.stop);
beforeEach(async () => {
  await shop.fill();
  await sql(`insert into auth.users values ('${ID}') on conflict do nothing`);
  await db.seed('customers', [
    { id: 1, auth_user_id: ID, email: 'ann@mail.test', full_name: 'Ann' },
    { id: 2, email: 'bob@mail.test', full_name: 'Bob' }
  ]);
  login('ann', { id: ID, email: 'ann@mail.test' });
  await db.seed('customer_addresses', [1, 2].map((id) => ({
    customer_id: id, full_name: 'X', phone: '+32', street: 'S', city: 'Gent', postal_code: '9000', country: 'Belgium'
  })));
  await sql(`insert into support_tickets (user_id, user_email, message) values ('${ID}', 'ann@mail.test', 'Help'), (null, 'bob@mail.test', 'Hi');
    insert into contact_messages (name, email, subject, message) values ('Ann', 'Ann@mail.test', 'S', 'M'), ('Bob', 'bob@mail.test', 'S', 'M');`);
});

test('a customer downloads their own data and nobody else\'s', async () => {
  const mine = await place({ customer_email: 'ann@mail.test' }, { token: 'ann' });
  await place({ customer_email: 'bob@mail.test' });
  const { json } = await api('GET', '/api/customers/me/data', { token: 'ann' });
  assert.equal(json.data.profile.email, 'ann@mail.test');
  assert.deepEqual([json.data.addresses.length, json.data.support.length], [1, 1]);
  assert.deepEqual(json.data.orders.map((order) => [order.id, order.items.length]), [[mine.id, 1]]);
  assert.ok(!JSON.stringify(json).includes('bob@mail.test'));
  assert.equal((await api('GET', '/api/customers/me/data')).status, 401);
});

test('the own order list tells what was bought, also when the product is gone', async () => {
  await place({ customer_email: 'ann@mail.test' }, { token: 'ann' });
  await place({ customer_email: 'bob@mail.test' });
  await sql(`update products set image_url = 'https://shop.test/rice.png' where id = 1`);
  const list = async () => (await api('GET', '/api/orders', { token: 'ann' })).json.data;
  const [order, ...others] = await list();
  assert.equal(others.length, 0);
  const [bought] = await db.rows('order_items');
  assert.deepEqual(order.items, [{ product_name: bought.product_name, quantity: bought.quantity, image_url: 'https://shop.test/rice.png' }]);
  assert.equal(order.items_count, bought.quantity);
  const { json } = await api('GET', `/api/orders/${order.id}`, { token: 'ann' });
  assert.equal(json.data.items[0].image_url, 'https://shop.test/rice.png');

  await sql('update order_items set product_id = 999999');
  assert.deepEqual((await list())[0].items.map((item) => [item.product_name, item.image_url]), [[bought.product_name, null]]);
  const forAdmin = await api('GET', '/api/orders', { token: shop.adminToken });
  assert.equal(forAdmin.json.data[0].items, undefined);
});

test('deleting an account removes the login and private data; the order stays for the bookkeeping', async () => {
  const order = await place({ customer_email: 'ann@mail.test', marketing_consent: true }, { token: 'ann' });
  await sql(`insert into product_reviews (product_id, order_id, order_item_id, customer_id, reviewer_name, reviewer_email, rating)
    values (1, ${order.id}, ${order.items[0].id}, 1, 'Ann', 'ann@mail.test', 5)`);
  assert.equal((await api('DELETE', '/api/customers/me')).status, 401);
  assert.equal((await api('DELETE', '/api/customers/me', { token: shop.adminToken })).status, 403);
  assert.equal((await api('DELETE', '/api/customers/me', { token: 'ann' })).status, 200);

  assert.deepEqual(db.deletedUsers, [ID]);
  assert.deepEqual((await db.rows('customers')).map((row) => row.id), [2]);
  assert.deepEqual((await db.rows('customer_addresses')).map((row) => row.customer_id), [2]);
  assert.deepEqual((await db.rows('support_tickets')).map((row) => row.user_email), ['bob@mail.test']);
  assert.deepEqual((await db.rows('contact_messages')).map((row) => row.email), ['bob@mail.test']);
  const [review] = await db.rows('product_reviews');
  assert.deepEqual([review.reviewer_name, review.reviewer_email, review.customer_id], ['Former customer', null, null]);
  const [kept] = await db.rows('orders');
  assert.deepEqual([kept.id, kept.customer_id, kept.marketing_consent, kept.customer_name], [order.id, null, false, 'Buyer']);
  assert.equal((await api('GET', '/api/orders', { token: 'ann' })).status, 401);
});
