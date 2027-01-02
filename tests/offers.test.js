// Tulsi Deals, the rules of a discount code, and the welcome offer with its personal codes.
const assert = require('node:assert/strict');
const { after, before, beforeEach, describe, test } = require('node:test');
const shop = require('./helpers/shop');

const { adminToken, api, db, login, mails, one, place, post, setStatus, sql, used } = shop;
before(() => shop.start());
after(() => shop.stop());
beforeEach(async () => {
  await shop.fill();
  mails.length = 0;
  // Rice (2) is on sale, and so is the small bag of tea. Meal 1 costs 14.50.
  await sql(`update products set original_price = 12 where id = 1; update product_variants set original_price = 9 where id = 1;
    update store_settings set smtp_host = 'mail.test', smtp_port = 465, smtp_email = 'shop@mail.test', smtp_password = 'x';
    select setval(pg_get_serial_sequence('coupons', 'id'), 100);`);
});

const cash = { payment: { method: 'cod' } };
const rice = { product_id: 1, quantity: 1 }; // 10.00, on sale
const gift = { product_id: 5, quantity: 1 }; // 3.00, not on sale
const bag = { product_id: 4, quantity: 1 }; // 30.00, category 2
const meal = { product_id: 1, product_type: 'special', quantity: 1 };
const admin = (method, url, body) => api(method, url, { token: adminToken, body });
const coupon = async (rules) => {
  const { status, json, text } = await admin('POST', '/api/coupons', { code: 'RULE', discountType: 'percentage', discountValue: 5, expiryDate: '2099-01-01', ...rules });
  assert.equal(status, 201, text);
  return json.data;
};
const quote = async (items, code = 'RULE', over = {}) => (await api('POST', '/api/orders/quote', { body: { items, coupon_code: code, ...over } })).json.data;
const given = async (items, code, over) => {
  const { totals, coupon_note: note, problems } = await quote(items, code, over);
  return [totals.discount_amount, problems.find((problem) => problem.code === 'coupon')?.message ?? note];
};

describe('Tulsi Deals', () => {
  const deals = async () => (await api('GET', '/api/deals')).json.data.map(({ product_id: id, variant_id: size }) => [id, size]);

  test('has every product and size that costs less than before', async () => {
    assert.deepEqual(await deals(), [[1, null], [3, 1]]);
    assert.equal((await api('GET', '/api/menu')).json.data.hasDeals, true);
  });

  test('a product leaves when its discount ends, and hidden products never show', async () => {
    await sql("update products set original_price = null; update product_variants set original_price = null; update products set original_price = 9 where id = 6");
    assert.deepEqual(await deals(), []);
    assert.equal((await api('GET', '/api/menu')).json.data.hasDeals, false);
  });

  test('a planned price puts a product in only while it runs', async () => {
    await sql('update products set original_price = null; update product_variants set original_price = null');
    const plan = (from, to) => db.seed('scheduled_pricing', [{ product_id: 4, product_type: 'normal', normal_price: 30, scheduled_price: 25, status: 'active', start_at: from, end_at: to }]);
    await plan('2020-01-01', '2020-02-01');
    await plan('2098-01-01', '2098-02-01');
    assert.deepEqual(await deals(), []);
    await plan('2020-01-01', '2098-02-01');
    assert.deepEqual(await deals(), [[4, null]]);
  });
});

describe('the rules of a code', () => {
  test('a code without rules works on everything, as before', async () => {
    await coupon({});
    assert.deepEqual(await given([rice, gift, bag]), [2.15, null]);
    assert.deepEqual(await given([meal]), [0.73, null]);
  });

  test('deals can be left out: the discount and the VAT only change for the other products', async () => {
    await coupon({ forDeals: false });
    const shown = await quote([rice, bag]);
    assert.equal(shown.totals.discount_amount, 1.5);
    assert.equal(shown.coupon_note, 'Tulsi Deals products are not included in this code.');
    assert.deepEqual(shown.taxes, [{ rate: 6, amount: 2.18 }]);
    assert.deepEqual(await given([rice]), [0, 'Tulsi Deals products are not included in this code.']);
    assert.deepEqual(await given([{ product_id: 3, variant_id: 1, quantity: 1 }, { product_id: 3, variant_id: 2, quantity: 1 }]), [0.25, 'Tulsi Deals products are not included in this code.']);
  });

  test('a planned price counts as a deal too', async () => {
    await coupon({ forDeals: false });
    await db.seed('scheduled_pricing', [{ product_id: 4, product_type: 'normal', normal_price: 30, scheduled_price: 20, status: 'active', start_at: '2020-01-01', end_at: '2098-01-01' }]);
    assert.deepEqual(await given([bag]), [0, 'Tulsi Deals products are not included in this code.']);
  });

  test('meals and normal products can each be switched off', async () => {
    const { id } = await coupon({ forMeals: false });
    assert.deepEqual(await given([meal]), [0, 'Meals are not included in this code.']);
    assert.deepEqual(await given([bag]), [1.5, null]);
    await admin('PUT', `/api/coupons/${id}`, { code: 'RULE', discountType: 'percentage', discountValue: 5, expiryDate: '2099-01-01', forMeals: true, forProducts: false });
    assert.deepEqual(await given([bag]), [0, 'This code is only for meals.']);
    assert.deepEqual(await given([meal]), [0.73, null]);
  });

  test('only some categories', async () => {
    await coupon({ categoryIds: [2] });
    assert.deepEqual(await given([gift, bag]), [1.5, 'This code is only for: Heavy.']);
  });

  test('the minimum counts only the products the code is for', async () => {
    await coupon({ forDeals: false, minSubtotal: 40 });
    assert.deepEqual(await given([rice, bag]), [0, 'This code works from €40.00. Add €10.00 more to use it. Tulsi Deals products are not included in this code.']);
    assert.deepEqual(await given([{ ...bag, quantity: 2 }]), [3, null]);
  });

  test('a fixed amount is never more than the products it is for', async () => {
    await coupon({ discountType: 'fixed', discountValue: 20, forDeals: false });
    assert.deepEqual(await given([rice, gift]), [3, 'Tulsi Deals products are not included in this code.']);
  });

  test('start date, first order only and uses per customer are checked again when ordering', async () => {
    const early = await coupon({ code: 'SOON', startsAt: '2098-01-01' });
    assert.deepEqual(await given([bag], 'SOON'), [0, 'This code is not valid yet']);
    assert.equal(early.starts_at.slice(0, 4), '2098');

    await coupon({ code: 'FIRST', firstOrderOnly: true });
    await coupon({ code: 'ONCE', usesPerEmail: 1 });
    const buy = async (code, email) => {
      const { totals } = await quote([bag], code, { address: { address_country: 'Belgium', address_city: 'Gent', address_postal_code: '9000' } });
      return post({ items: [bag], coupon_code: code, customer_email: email, total_amount: totals.total_amount, ...cash });
    };
    const first = await buy('FIRST', 'New@mail.test');
    assert.equal(first.status, 201, first.text);
    assert.match((await buy('FIRST', 'new@mail.test')).json.error, /only for your first order/);
    assert.deepEqual(await given([bag], 'FIRST', { customer_email: 'NEW@mail.test' }), [0, 'This code is only for your first order.']);
    assert.equal((await buy('ONCE', 'new@mail.test')).status, 201);
    assert.match((await buy('ONCE', 'new@mail.test')).json.error, /already used/);
    // A cancelled order does not count.
    await setStatus(first.json.data.order, 'Cancelled');
    await sql("update orders set status = 'Cancelled'");
    assert.equal((await buy('FIRST', 'new@mail.test')).status, 201);
  });

  test('two first orders at the same moment: only one gets the discount', async () => {
    const { id } = await coupon({ code: 'FIRST', firstOrderOnly: true });
    const answers = await Promise.all([1, 2, 3].map(() => post({ items: [bag], coupon_code: 'FIRST', total_amount: 31, ...cash })));
    assert.equal(answers.filter(({ status }) => status === 201).length, 1, answers.map(({ text }) => text).join());
    assert.equal(await used(id), 1);
  });

  for (const [name, rules] of [
    ['nothing to work on', { forProducts: false, forMeals: false }], ['an end before the start', { startsAt: '2099-02-01' }], ['days without personal codes', { validDays: 30 }],
    ['no end at all', { expiryDate: null }], ['no categories', { categoryIds: [] }], ['a minimum of zero', { minSubtotal: 0 }], ['a broken date', { startsAt: 'soon' }],
    ['a text as switch', { forMeals: 'no' }], ['half a use', { usesPerEmail: 0.5 }], ['a text as category', { categoryIds: ['rice'] }]
  ]) {
    test(`refused: ${name}`, async () => {
      const { status } = await admin('POST', '/api/coupons', { code: 'BAD', discountType: 'percentage', discountValue: 5, expiryDate: '2099-01-01', ...rules });
      assert.equal(status, 400);
      assert.equal((await db.rows('coupons')).some(({ code }) => code === 'BAD'), false);
    });
  }

  test('saving without the new rules does not change them', async () => {
    const { id } = await coupon({ forDeals: false, minSubtotal: 40, categoryIds: [1] });
    await admin('PUT', `/api/coupons/${id}`, { code: 'RULE', discountType: 'percentage', discountValue: 7, expiryDate: '2099-01-01' });
    const saved = await one('coupons', id);
    assert.deepEqual([Number(saved.discount_value), saved.for_deals, Number(saved.min_subtotal), saved.category_ids.map(Number)], [7, false, 40, [1]]);
  });
});

describe('the welcome offer', () => {
  const welcome = { code: 'HELLO', isPersonal: true, expiryDate: null, validDays: 30, minSubtotal: 20, firstOrderOnly: true, forDeals: false, forMeals: false };
  const open = async (rules = {}) => {
    const { id } = await coupon({ ...welcome, ...rules });
    const { status, text } = await admin('PUT', '/api/welcome-offer', { is_active: true, coupon_id: id, title: 'Welcome', message: 'Hi' });
    assert.equal(status, 200, text);
    return id;
  };
  const join = (email) => api('POST', '/api/newsletter', { body: { email } });
  const codes = () => db.rows('coupon_codes');

  test('the shop shows the offer only while it is on and its code works', async () => {
    const shown = async () => (await api('GET', '/api/menu')).json.data.welcome;
    assert.equal(await shown(), null);
    const id = await open();
    assert.deepEqual(await shown(), {
      title: 'Welcome', message: 'Hi', discount: '5%', is_first_order: true,
      conditions: ['For orders from €20.00', 'Valid for 30 days', 'Not for meals', 'Not for Tulsi Deals products', 'Cannot be combined with other codes']
    });
    await sql(`update coupons set status = 'inactive' where id = ${id}`);
    assert.equal(await shown(), null);
  });

  test('one personal code per address, by email only, and it works for that address once', async () => {
    const id = await open();
    const answers = [await join('Asha@Mail.test'), await join('asha@mail.test')];
    assert.deepEqual(answers.map(({ text }) => text), Array(2).fill('{"success":true,"data":null}'));
    const [own, ...more] = await codes();
    assert.equal(more.length, 0);
    assert.match(own.code, /^HELLO-[A-Z2-9]{8}$/);
    assert.ok(own.sent_at);
    assert.equal(Math.round((new Date(own.expires_at) - Date.now()) / 864e5), 30);
    assert.deepEqual(mails.map(({ to }) => to), ['asha@mail.test']);
    assert.ok(mails[0].html.includes(own.code) && mails[0].html.includes('/newsletter#'));

    assert.deepEqual(await given([bag], 'HELLO', { customer_email: 'asha@mail.test' }), [0, 'This code is personal. Please use the code from your email.']);
    assert.match((await given([bag], own.code, { customer_email: 'other@mail.test' }))[1], /another email address/);
    assert.deepEqual(await given([bag], own.code.toLowerCase(), { customer_email: 'asha@mail.test' }), [1.5, null]);

    const buy = (email) => post({ items: [bag], coupon_code: own.code, customer_email: email, total_amount: 31, ...cash });
    assert.equal((await buy('other@mail.test')).status, 400);
    const bought = await buy('asha@mail.test');
    assert.equal(bought.status, 201, bought.text);
    assert.deepEqual([bought.json.data.order.coupon_code, await used(id)], [own.code, 1]);
    assert.equal((await buy('asha@mail.test')).status, 400);
    const { people, total } = (await admin('GET', '/api/newsletter')).json.data;
    assert.deepEqual([total, people[0].email, people[0].is_used, people[0].code], [1, 'asha@mail.test', true, own.code]);
  });

  test('checking a personal code never tells whose it is', async () => {
    await open();
    await join('asha@mail.test');
    const { text } = await api('POST', '/api/coupons/validate', { body: { code: (await codes())[0].code } });
    assert.ok(!text.includes('asha'));
  });

  test('joining at the same moment gives one code and one email', async () => {
    await open();
    await Promise.all([1, 2, 3, 4].map(() => join('asha@mail.test')));
    assert.deepEqual([(await codes()).length, mails.length], [1, 1]);
  });

  test('someone who ordered before joins the newsletter but gets no first-order code', async () => {
    await open();
    await place({ customer_email: 'old@mail.test' });
    await join('old@mail.test');
    assert.deepEqual([(await codes()).length, (await db.rows('newsletter_subscribers')).length], [0, 1]);
  });

  test('while the offer is off people can still join', async () => {
    await join('asha@mail.test');
    assert.deepEqual([(await codes()).length, (await db.rows('newsletter_subscribers')).length, mails.length], [0, 1, 0]);
  });

  test('an expired personal code is refused', async () => {
    await open();
    await join('asha@mail.test');
    await sql("update coupon_codes set expires_at = now() - interval '1 minute'");
    assert.deepEqual(await given([bag], (await codes())[0].code, { customer_email: 'asha@mail.test' }), [0, 'Coupon expired']);
  });

  test('a code that could not be sent is sent later by the scheduler', async () => {
    await open();
    await sql('update store_settings set smtp_host = null');
    assert.equal((await join('asha@mail.test')).status, 200);
    assert.equal((await codes())[0].sent_at, null);
    await sql("update store_settings set smtp_host = 'mail.test'; update coupon_codes set next_attempt_at = now()");
    await shop.runScheduler();
    await shop.runScheduler();
    assert.equal(mails.filter(({ to }) => to === 'asha@mail.test').length, 1);
  });

  test('a new account gets a code; the newsletter only when asked for; later visits give nothing', async () => {
    await open();
    login('t1', { id: '00000000-0000-4000-8000-000000000001', email: 'a@mail.test' });
    login('t2', { id: '00000000-0000-4000-8000-000000000002', email: 'b@mail.test', metadata: { wants_news: true } });
    await sql("insert into auth.users (id) values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002') on conflict do nothing");
    for (const token of ['t1', 't2', 't1']) assert.equal((await api('POST', '/api/customers', { token, body: { full_name: 'A' } })).status, 201);
    assert.deepEqual((await codes()).map(({ email, source }) => [email, source]), [['a@mail.test', 'account'], ['b@mail.test', 'account']]);
    assert.deepEqual((await db.rows('newsletter_subscribers')).map(({ email }) => email), ['b@mail.test']);
    const mine = (await api('GET', '/api/customers/me/data', { token: 't2' })).json.data;
    assert.deepEqual([mine.newsletter.length, mine.welcome_codes.length], [1, 1]);
    assert.equal((await api('DELETE', '/api/customers/me', { token: 't2' })).status, 200);
    assert.deepEqual([(await codes()).length, (await db.rows('newsletter_subscribers')).length], [1, 0]);
  });

  test('leaving the newsletter needs the secret link', async () => {
    await join('asha@mail.test');
    const [{ leave_token: token }] = await db.rows('newsletter_subscribers');
    for (const wrong of ['x', '00000000-0000-4000-8000-000000000001', undefined]) await api('POST', '/api/newsletter/leave', { body: { token: wrong } });
    assert.equal((await db.rows('newsletter_subscribers')).length, 1);
    await api('POST', '/api/newsletter/leave', { body: { token } });
    assert.equal((await db.rows('newsletter_subscribers')).length, 0);
  });

  test('the admin searches, filters and removes subscribers', async () => {
    for (const email of ['a@mail.test', 'b@mail.test', 'c@shop.test']) await join(email);
    const list = async (query) => (await admin('GET', `/api/newsletter?${query}`)).json.data;
    assert.deepEqual([(await list('search=mail')).total, (await list('pageSize=1&page=2')).people.length, (await list('only=newsletter')).total], [2, 1, 3]);
    const ids = (await list('search=mail')).people.map((person) => person.subscriber_id);
    assert.equal((await admin('POST', '/api/newsletter/remove', { ids })).json.data.removed, 2);
    assert.equal((await admin('POST', '/api/newsletter/remove', { ids: [] })).status, 400);
    for (const [method, url] of [['GET', '/api/newsletter'], ['POST', '/api/newsletter/remove'], ['GET', '/api/welcome-offer'], ['PUT', '/api/welcome-offer']]) assert.equal((await api(method, url)).status, 401);
  });

  test('the offer needs a code that works, and its code cannot be deleted', async () => {
    await sql("insert into coupons (id, code, discount_type, discount_value, expiry_date, status) values (901, 'PASTONE', 'fixed', 2, '2020-01-01', 'active'), (902, 'OFFONE', 'fixed', 2, '2099-01-01', 'inactive')");
    for (const id of [901, 902, 903]) assert.equal((await admin('PUT', '/api/welcome-offer', { is_active: true, coupon_id: id, title: 'x' })).status, 400);
    assert.equal((await admin('PUT', '/api/welcome-offer', { is_active: true, coupon_id: null, title: 'x' })).status, 400);
    const id = await open();
    const gone = await admin('DELETE', `/api/coupons/${id}`);
    assert.match(gone.json.error, /welcome offer uses this code/);
  });

  test('an existing code for everyone: each customer gets a personal copy, and the code itself stays as it was', async () => {
    const id = await open({ code: 'SAVE', isPersonal: false, validDays: null, expiryDate: '2099-01-31T12:00:00Z', firstOrderOnly: false });
    const { shown, totals, is_running: isRunning } = (await admin('GET', '/api/welcome-offer')).json.data;
    assert.deepEqual([isRunning, shown.discount, shown.is_first_order, totals], [true, '5%', false, { subscribers: 0, codes: 0, used: 0 }]);
    assert.ok(shown.conditions.includes('Valid until 31 January 2099'));
    await join('asha@mail.test');
    const [own] = await codes();
    assert.match(own.code, /^SAVE-[A-Z2-9]{8}$/);
    const use = (email, code) => post({ items: [bag], coupon_code: code, customer_email: email, total_amount: 31, ...cash });
    const refused = await use('other@mail.test', own.code);
    assert.deepEqual([refused.status, /another email address/.test(refused.text)], [400, true]);
    const first = await use('asha@mail.test', own.code);
    assert.equal(first.status, 201, first.text);
    assert.equal((await use('asha@mail.test', own.code)).status, 400, 'the copy works once');
    for (const email of ['asha@mail.test', 'other@mail.test', 'other@mail.test']) assert.equal((await use(email, 'SAVE')).status, 201, 'the code for everyone has no limit');
    assert.equal(await used(id), 4);
    assert.deepEqual((await admin('GET', '/api/welcome-offer')).json.data.totals, { subscribers: 1, codes: 1, used: 1 });
  });

  for (const email of ['', 'x', 'a b@mail.test', `${'a'.repeat(260)}@mail.test`, { a: 1 }, ['a@mail.test', 'b@mail.test']]) {
    test(`not an address: ${JSON.stringify(email).slice(0, 30)}`, async () => {
      assert.equal((await join(email)).status, 400);
    });
  }
});
