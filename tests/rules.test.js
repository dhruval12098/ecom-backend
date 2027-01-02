// VAT inside the prices, orders that are never erased, and mistakes in the admin that are refused.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { after, before, beforeEach, test } = require('node:test');
const shop = require('./helpers/shop');
const { AdminsService } = require('../services/adminsService');
const { signAdminToken } = require('../middleware/auth');
const { EmailTexts } = require('../services/emailTexts');
const { includedVat, vatOfOrder } = require('../utils/vat');

const { adminToken: token, api, db, one, pay, place, post, setStatus, sql, state, stock } = shop;
const cash = { payment: { method: 'cod' } };
const staff = signAdminToken({ id: 2, email: 'staff@shop.test', session_version: 1 });
before(shop.start);
after(shop.stop);
beforeEach(async () => {
  await shop.fill();
  await db.seed('admins', { id: 2, email: 'staff@shop.test', role: 'staff', session_version: 1, password_hash: 'x' });
  // The rows above have fixed numbers, so the counters start after them.
  await sql("select setval(pg_get_serial_sequence('vat_rates', 'id'), 100), setval(pg_get_serial_sequence('products', 'id'), 100)");
  AdminsService.forgetSessions();
});
const ask = (method, url, body, pass = token) => api(method, url, { token: pass, body });

// ---- VAT ----
test('the examples of the client: 2.20 has 0.12 VAT in it, 13.49 has 0.76', () => {
  const vat = (cents, rate) => includedVat([{ cents, rate }]).ofLines[0];
  assert.deepEqual([vat(220, 6), vat(1349, 6), vat(1000, 21), vat(1000, 12), vat(1000, 0)], [12, 76, 174, 107, 0]);
});

test('the VAT of the lines always adds up to the VAT of each rate and of the order', () => {
  for (let round = 0; round < 500; round += 1) {
    const lines = Array.from({ length: 1 + (round % 12) }, (_, n) => ({ cents: ((round * 7919 + n * 104729) % 5000) / 1.37, rate: [6, 12, 21][(round + n) % 3] }));
    const { ofLines, ofRates } = includedVat(lines);
    for (const [rate, total] of ofRates) {
      const gross = lines.filter((line) => line.rate === rate).reduce((sum, line) => sum + line.cents, 0);
      assert.equal(ofLines.filter((_, n) => lines[n].rate === rate).reduce((sum, cents) => sum + cents, 0), total);
      assert.ok(Math.abs(total - (gross * rate) / (100 + rate)) <= 0.5 + 1e-6);
    }
    assert.ok(ofLines.every((cents) => cents >= 0));
  }
});

test('an order keeps the rate and the VAT it was sold with, whatever changes later', async () => {
  const order = await place({ coupon_code: 'TEN', total_amount: 90, items: [{ product_id: 1, quantity: 2 }, { product_id: 2, quantity: 1 }] });
  assert.equal(order.prices_include_vat, true);
  assert.deepEqual(order.items.map(({ tax_percent: rate, vat_amount: vat }) => [Number(rate), Number(vat)]), [[6, 1.02], [21, 12.5]]);
  assert.equal(Number(order.tax_amount), 13.52);
  await ask('PUT', '/api/vat-rates/1', { name: 'Food', percentage: 9, is_default: true });
  await sql('update products set vat_rate_id = 2');
  const [reported] = (await ask('GET', '/api/reports/orders?status=pending')).json.data;
  assert.deepEqual(reported.items.map((item) => Number(item.tax_percent)), [6, 21]);
  assert.deepEqual(vatOfOrder(order, order.items), [{ rate: 6, vat: 1.02, net: 16.98 }, { rate: 21, vat: 12.5, net: 59.5 }]);
  const { json } = await api('POST', '/api/orders/quote', { body: { items: [{ product_id: 5, quantity: 1 }] } });
  assert.equal(json.data.items[0].tax_rate, 12);
});

test('mails show the included VAT; an order from before still shows its added tax', async () => {
  const order = await place();
  const html = EmailTexts.buildInvoiceHtml({ order, items: order.items, settings: { currency_code: 'EUR' } });
  assert.match(html, /Including 6% VAT \(on €18\.87\)/);
  assert.doesNotMatch(html, />Tax</);
  const old = { ...order, prices_include_vat: false, tax_amount: 1.2 };
  const before = EmailTexts.buildOrderEmail({ order: old, items: order.items, settings: { currency_code: 'EUR' } });
  assert.match(before.html || before, />Tax</);
  assert.doesNotMatch(before.html || before, /Including/);
  const pdf = await fetch(`http://127.0.0.1:${shop.port()}/api/orders/${order.id}/invoice`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
});

test('VAT rates: added, changed, one default, never deleted while in use', async () => {
  const list = async () => (await ask('GET', '/api/vat-rates')).json.data;
  assert.deepEqual((await list()).map((rate) => [Number(rate.percentage), rate.is_default, rate.products, rate.meals]), [[6, true, 6, 1], [12, false, 0, 0], [21, false, 1, 0]]);
  const { status, json } = await ask('POST', '/api/vat-rates', { name: 'Zero', percentage: 0 });
  assert.equal(status, 201);
  for (const body of [{ name: '', percentage: 3 }, { name: 'X', percentage: -1 }, { name: 'X', percentage: 101 }, { name: 'X', percentage: 'a' }, { name: 'X', percentage: 3, status: 'maybe' }]) {
    assert.equal((await ask('POST', '/api/vat-rates', body)).status, 400, JSON.stringify(body));
  }
  for (const body of [{ name: 'X', percentage: 6 }, { name: 'food', percentage: 3 }, { name: 'X', percentage: 3, status: 'inactive', is_default: true }]) {
    assert.equal((await ask('POST', '/api/vat-rates', body)).status, 409, JSON.stringify(body));
  }
  assert.equal((await ask('PUT', '/api/vat-rates/1', { name: 'Food', percentage: 6 })).status, 409, 'there must be a default');
  assert.equal((await ask('PUT', '/api/vat-rates/2', { name: 'Middle', percentage: 12, is_default: true })).status, 200);
  assert.deepEqual((await list()).filter((rate) => rate.is_default).map((rate) => rate.id), [2]);
  assert.equal((await ask('DELETE', '/api/vat-rates/2')).status, 409, 'the default');
  const used = await ask('DELETE', '/api/vat-rates/3');
  assert.deepEqual([used.status, /1 products/.test(used.json.error)], [409, true]);
  assert.equal((await ask('DELETE', `/api/vat-rates/${json.data.id}`)).status, 200);
  assert.equal((await list()).length, 3);
  assert.equal((await ask('GET', '/api/vat-rates', undefined, staff)).status, 200);
  for (const [method, url] of [['POST', ''], ['PUT', '/2'], ['DELETE', '/3']]) {
    assert.equal((await ask(method, `/api/vat-rates${url}`, { name: 'S', percentage: 1 }, staff)).status, 403);
    assert.equal((await api(method, `/api/vat-rates${url}`, { body: {} })).status, 401);
  }
});

test('updating the live data: every price, rate and old order stays the same', async () => {
  const dir = path.join(__dirname, '../supabase/migrations');
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
  const pg = new PGlite();
  const run = async (names) => {
    for (const name of names) await pg.exec(`${fs.readFileSync(path.join(dir, name), 'utf8')}; set search_path = public; set row_security = on;`);
  };
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users (id uuid primary key);');
  await run(files.filter((name) => name < '20270105'));
  await pg.exec(`insert into store_settings (id, store_name, tax_rate) values (1, 'Shop', 6) on conflict (id) do update set tax_rate = 6;
    insert into categories (id, name, slug) values (1, 'A', 'a'); insert into subcategories (id, category_id, name, slug) values (1, 1, 'B', 'b');
    insert into products (id, subcategory_id, name, slug, price, tax_percent, stock_quantity) values (1, 1, 'P1', 'p1', 0, null, 5), (2, 1, 'P2', 'p2', 3, 6, 5), (3, 1, 'P3', 'p3', 4, 21, 5), (13, 1, 'Rice', 'rice', 9, 16, 5), (14, 1, 'Gone', 'gone', 9, 21, 5);
    delete from products where id = 14;
    insert into orders (id, order_number, status, customer_name, customer_email, customer_phone, address_street, address_country, subtotal, tax_amount, total_amount)
      values (1, 'N1', 'Delivered', 'A', 'a@b.c', '1', 's', 'Belgium', 10, 0.6, 10.6);
    insert into order_items (order_id, product_id, product_type, product_name, unit_price, quantity, total_price)
      values (1, 3, 'normal', 'P3', 4, 1, 4), (1, 1, 'normal', 'P1', 1, 1, 1), (1, 3, 'special', 'Meal', 5, 1, 5), (1, 14, 'normal', 'Gone', 1, 1, 1)`);
  await run(files.filter((name) => name >= '20270105'));
  const rows = async (query) => (await pg.query(query)).rows;
  assert.deepEqual((await rows('select percentage::float as p, status, is_default from vat_rates order by percentage')), [
    { p: 6, status: 'active', is_default: true }, { p: 12, status: 'active', is_default: false }, { p: 16, status: 'inactive', is_default: false }, { p: 21, status: 'active', is_default: false }]);
  assert.deepEqual((await rows('select p.id, p.price::float as price, r.percentage::float as rate from products p left join vat_rates r on r.id = p.vat_rate_id order by p.id')),
    [{ id: 1, price: 0, rate: null }, { id: 2, price: 3, rate: 6 }, { id: 3, price: 4, rate: 21 }, { id: 13, price: 9, rate: 16 }]);
  assert.deepEqual((await rows('select tax_percent::float as rate, vat_amount from order_items order by id')).map((row) => [row.rate, row.vat_amount]), [[21, null], [6, null], [6, null], [6, null]]);
  assert.deepEqual((await rows('select total_amount::float as total, tax_amount::float as tax, prices_include_vat as included from orders')), [{ total: 10.6, tax: 0.6, included: false }]);
  await pg.query('select restore_deleted_product((select id from deleted_products))');
  assert.deepEqual(await rows('select r.percentage::float as rate from products p join vat_rates r on r.id = p.vat_rate_id where p.id = 14'), [{ rate: 21 }]);
  await pg.close();
});

// ---- Orders ----
test('nobody can delete an order; only the owner archives a finished one, and nothing of it is lost', async () => {
  const order = await place(cash);
  const url = `/api/orders/${order.id}/archive`;
  assert.equal((await ask('DELETE', `/api/orders/${order.id}`)).status, 404);
  assert.equal((await ask('POST', url, {})).status, 409, 'still open');
  await setStatus(order, 'Delivered');
  assert.equal((await ask('POST', url, {}, staff)).status, 403);
  assert.equal((await api('POST', url, { body: {}, orderToken: order.pass })).status, 401);
  const count = async () => Promise.all(['orders', 'order_items', 'payments', 'order_status_history', 'email_jobs'].map(async (table) => (await db.rows(table)).length));
  const was = await count();
  assert.equal((await ask('POST', url, {})).status, 200);
  assert.deepEqual(await count(), was);
  const list = async (extra = '') => (await ask('GET', `/api/orders?page=1${extra}`)).json.total;
  assert.deepEqual([await list(), await list('&archived=1')], [0, 1]);
  assert.equal((await ask('GET', '/api/reports/orders?status=delivered')).json.data.length, 1, 'still in the books');
  assert.equal((await api('GET', `/api/orders/${order.id}`, { orderToken: order.pass })).status, 200, 'the customer still sees it');
  assert.equal((await setStatus(order, 'Cancelled')).status, 409);
  assert.equal((await ask('POST', url, { archived: false })).status, 200);
  assert.deepEqual([await list(), await list('&archived=1')], [1, 0]);
});

test('the status follows the money', async () => {
  const [unpaid, paid, cod] = [await place(), await place(), await place(cash)];
  for (const status of ['Confirmed', 'Preparing', 'Out for delivery', 'Delivered', 'Refunded']) assert.equal((await setStatus(unpaid, status)).status, 409, status);
  assert.equal(await state(unpaid), 'pending/pending');
  assert.equal((await setStatus(unpaid, 'Cancelled')).status, 200);

  await pay(paid);
  const refused = await setStatus(paid, 'Cancelled');
  assert.deepEqual([refused.status, /Refund button/.test(refused.json.error), await state(paid)], [409, true, 'confirmed/paid']);
  for (const status of ['Preparing', 'Out for delivery', 'Delivered']) assert.equal((await setStatus(paid, status)).status, 200, status);
  assert.equal((await shop.refund(paid)).status, 200);

  for (const status of ['Confirmed', 'Delivered', 'Cancelled', 'Refunded']) assert.equal((await setStatus(cod, status)).status, 200, status);
  assert.equal((await setStatus(cod, 'Delivered')).status, 409);
});

test('a closed shop takes no orders, except from the owner with a private link; started payments can be finished', async () => {
  const order = await place();
  await sql('update store_settings set maintenance_enabled = true');
  const { status, json } = await post();
  assert.deepEqual([status, json.code, (await db.rows('orders')).length, await stock()], [503, 'closed', 1, 8]);
  assert.equal((await post({}, { headers: { 'X-Preview-Pass': 'x'.repeat(43) } })).status, 503);
  const code = (await ask('POST', '/api/preview-links', {})).json.data.link.split('#')[1];
  const { pass } = (await api('POST', '/api/preview-links/open', { body: { code } })).json.data;
  assert.equal((await post({}, { headers: { 'X-Preview-Pass': pass } })).status, 201);
  await pay(order);
  assert.equal(await state(order), 'confirmed/paid');
  await sql('update store_settings set maintenance_enabled = false');
  assert.equal((await post()).status, 201);
});

test('an abandoned card order is found behind hundreds of older open orders', async () => {
  const card = await place();
  await shop.openPage(card);
  await sql(`insert into orders (id, order_number, status, customer_name, customer_email, customer_phone, address_street, address_country, subtotal, total_amount, created_at)
      select -n, 'OLD-' || n, 'Pending', 'Old', 'o@mail.test', '1', 's', 'Belgium', 1, 1, now() - interval '30 days' from generate_series(1, 700) n;
    insert into payments (order_id, method, status, amount) select -n, 'cod', 'Pending', 1 from generate_series(1, 700) n`);
  await shop.makeOld(card, 5);
  await shop.runScheduler();
  assert.deepEqual([await state(card), await stock()], ['cancelled/expired', 10]);
});

test('unconfirmed cash orders are only cancelled when the shop chose a number of hours', async () => {
  const [old, confirmed, paid, fresh] = [await place(cash), await place(cash), await place(cash), await place(cash)];
  await setStatus(confirmed, 'Confirmed');
  await ask('POST', `/api/payments/${paid.id}/mark-paid-cod`);
  for (const order of [old, confirmed, paid]) await shop.makeOld(order, 100);
  await shop.runScheduler();
  assert.deepEqual([await state(old), await stock()], ['pending/pending', 2]);
  for (const hours of [0, -1, 1.5, 9999, 'x']) assert.equal((await ask('PUT', '/api/settings', { cash_order_hours: hours })).status, 400, String(hours));
  assert.equal((await ask('PUT', '/api/settings', { cash_order_hours: 48 })).status, 200);
  await shop.runScheduler();
  assert.deepEqual(await Promise.all([old, confirmed, paid, fresh].map(state)), ['cancelled/cancelled', 'confirmed/pending', 'pending/paid', 'pending/pending']);
  assert.equal(await stock(), 4);
  await ask('PUT', '/api/settings', { cash_order_hours: null });
  assert.equal((await one('store_settings', 1)).cash_order_hours, null);
});

// ---- Products ----
const rice = (over = {}) => ({ subcategoryId: 1, name: 'Rice', slug: 'rice', price: 10, ...over });
test('a product form that was open during a sale does not bring sold items back', async () => {
  await place(cash); // 10 became 8
  const old = await ask('PUT', '/api/products/1', rice({ price: 12, stockQuantity: 20, stockWas: 10 }));
  assert.deepEqual([old.status, await stock(), Number((await one('products', 1)).price)], [400, 8, 10], 'nothing is saved');
  assert.match(old.json.error, /It is now 8/);
  assert.equal((await ask('PUT', '/api/products/1', rice({ price: 12 }))).status, 200);
  assert.deepEqual([await stock(), Number((await one('products', 1)).price)], [8, 12], 'without stock the rest is saved');
  assert.equal((await ask('PUT', '/api/products/1', rice({ stockQuantity: 20, stockWas: 8 }))).status, 200);
  assert.equal(await stock(), 20);
  const size = { name: '250 g', price: 7.35 };
  assert.equal((await ask('PUT', '/api/products/variants/1', { ...size, stockQuantity: 9, stockWas: 5 })).status, 400);
  assert.equal((await ask('PUT', '/api/products/variants/1', { ...size, stockQuantity: 9, stockWas: 3 })).status, 200);
  assert.equal((await ask('PUT', '/api/products/variants/2', { name: 'Loose', price: 5, stockQuantity: 4, stockWas: 0 })).status, 200, 'an empty stock counts as 0');
  assert.equal((await ask('PUT', '/api/inventory/1', { stockQuantity: 5, stockWas: 8 })).status, 400);
  assert.equal((await ask('PUT', '/api/inventory/1', { stockQuantity: 5, stockWas: 20 })).status, 200);
});

test('a short save never publishes a draft or empties a product', async () => {
  await sql("update products set description = 'Text', image_url = 'https://x.test/a.jpg', sku = 'S' where id = 6");
  assert.equal((await ask('PUT', '/api/products/6', { subcategoryId: 1, name: 'Hidden', slug: 'hidden', price: 3 })).status, 200);
  const { status, description, image_url: image, sku, stock_quantity: left } = await one('products', 6);
  assert.deepEqual([status, description, image, sku, left], ['inactive', 'Text', 'https://x.test/a.jpg', 'S', 5]);
});

test('changing only the stock of a size keeps its discount', async () => {
  await sql("update product_variants set original_price = 9, discount_percentage = '20% Off', sku = 'V' where id = 1");
  assert.equal((await ask('PUT', '/api/products/variants/1', { name: '250 g', price: 7.35, stockQuantity: 6, stockWas: 3 })).status, 200);
  const { original_price: old, discount_percentage: off, sku, stock_quantity: left } = await one('product_variants', 1);
  assert.deepEqual([Number(old), off, sku, left], [9, '20% Off', 'V', 6]);
});

test('two products never share a web address', async () => {
  const other = await ask('POST', '/api/products', rice({ subcategoryId: 2 }));
  assert.deepEqual([other.status, other.json.data.slug], [201, 'rice-2']);
  assert.equal((await ask('POST', '/api/products', rice())).status, 400, 'the same name in the same place');
  assert.equal((await ask('PUT', '/api/products/4', rice({ subcategoryId: 2, name: 'Big bag', slug: 'tea' }))).json.data.slug, 'tea-2');
  for (const slug of ['rice', 'rice-2', 'tea', 'tea-2']) assert.equal((await api('GET', `/api/products/slug/${slug}`)).status, 200, slug);
});

test('a number that does not exist is "not found", not a server error', async () => {
  for (const url of ['/api/products/99999', '/api/special-products/99999', '/api/products/slug/nope']) assert.equal((await api('GET', url)).status, 404, url);
  assert.equal((await db.rows('problems').catch(() => []))?.length || 0, 0);
});

test('a meal category with meals is not deleted; an empty one is', async () => {
  await db.seed('special_categories', [{ id: 1, name: 'Lunch', slug: 'lunch' }, { id: 2, name: 'Empty', slug: 'empty' }]);
  await db.seed('special_subcategories', [{ id: 1, category_id: 1, name: 'Hot', slug: 'hot' }, { id: 2, category_id: 2, name: 'Cold', slug: 'cold' }]);
  await sql('update special_products set category_id = 1, subcategory_id = 1');
  for (const url of ['/api/special-categories/1', '/api/special-subcategories/1']) {
    const { status, json } = await ask('DELETE', url);
    assert.deepEqual([status, /still meals in it/.test(json.error)], [409, true]);
  }
  assert.equal((await ask('DELETE', '/api/special-categories/2')).status, 200);
  assert.deepEqual([(await db.rows('special_categories')).length, (await db.rows('special_subcategories')).length, (await one('special_products', 1)).category_id], [1, 1, 1]);
});

test('changing a subcategory keeps its place in the menu', async () => {
  await sql('update subcategories set sort_order = 7 where id = 1');
  assert.equal((await ask('PUT', '/api/subcategories/1', { categoryId: 1, name: 'Rice and more' })).status, 200);
  assert.equal((await one('subcategories', 1)).sort_order, 7);
});

test('a new home section never replaces one with the same key', async () => {
  const add = (body) => api('POST', '/api/homepage-section-defs', { token, body: { section_key: 'party', title: 'Party', type: 'banner', subtitle: 'Old', ...body } });
  assert.equal((await add({ is_new: true })).status, 201);
  const again = await add({ is_new: true, title: 'Other' });
  assert.equal(again.status, 409);
  assert.match(again.json.error, /already a section/);
  // Saving the section itself still works.
  assert.equal((await add({ title: 'Changed' })).status, 201);
});

// ---- Home sections in the admin ----
test('home sections: one answer with every section and its products, and the list to choose from', async () => {
  await db.seed('homepage_section_defs', [{ section_key: 'top', title: 'Top', type: 'products', sort_order: 1 }, { section_key: 'old', title: 'Old', type: 'products', sort_order: 2, is_active: false }]);
  await db.seed('homepage_sections', [{ section_key: 'top', product_id: 3, sort_order: 2 }, { section_key: 'top', product_id: 1, sort_order: 1 }]);
  const { json: body } = await ask('GET', '/api/homepage-sections/overview');
  assert.deepEqual(body.data.defs.map((def) => def.section_key), ['top', 'old']);
  assert.deepEqual(body.data.items.top.map((item) => item.product.id), [1, 3]);
  const { json: choices } = await ask('GET', '/api/homepage-sections/choices');
  assert.ok([1, 3, 6].every((id) => choices.data.some((product) => product.id === id)), 'drafts can be chosen too, as before');
  assert.ok(choices.data.some(({ variants }) => variants.length > 0));
  for (const path of ['overview', 'choices']) assert.equal((await api('GET', `/api/homepage-sections/${path}`)).status, 401);
});
