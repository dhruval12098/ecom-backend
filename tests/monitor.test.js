// Two-step login, the activity log, the problem list and the text of errors and emails. Runs on a real Postgres.
process.env.TEST_DB = 'postgres';
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { after, before, beforeEach, describe, test } = require('node:test');
const { adminToken: owner, api, db, mails, port, start, stop } = require('./helpers/testApp');
const { AdminsService } = require('../services/adminsService');
const { EmailService } = require('../services/emailService');
const { EmailQueueService } = require('../services/emailQueueService');
const { clean } = require('../middleware/replies');
const twoStep = require('../utils/twoStep');

const PASSWORD = 'correct horse 1';
const EMAIL = 'two@shop.test';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);
const logIn = (code) => api('POST', '/api/admin-auth/login', { body: { email: EMAIL, password: PASSWORD, ...(code ? { code } : {}) } });
const smtp = { id: 1, store_name: 'Shop', smtp_host: 'mail.test', smtp_port: 465, smtp_email: 'shop@shop.test', smtp_password: 'x' };
const scheduler = () => api('GET', '/api/orders/email-queue/process', { headers: { 'x-cron-key': 'test-cron-key' } });
const sql = async (text) => (await db.ready).query(text);

before(async () => {
  await db.ready;
  await start();
});
after(stop);
beforeEach(async () => {
  await db.reset();
  mails.length = 0;
  AdminsService.forgetSessions();
});

describe('two-step login', () => {
  const setUp = async () => {
    await db.seed('admins', { email: EMAIL, role: 'staff', password_hash: passwordHash });
    const { token } = (await logIn()).json.data;
    const begin = await api('POST', '/api/admin-auth/two-step/start', { token, body: { currentPassword: PASSWORD } });
    const { secret, address } = begin.json.data;
    // The code of the step before, so the next code is still unused.
    const confirm = await api('POST', '/api/admin-auth/two-step/confirm', { token, body: { code: twoStep.codeAt(secret, twoStep.currentStep() - 1) } });
    return { token, secret, address, confirm, codes: confirm.json.data?.recoveryCodes };
  };
  const codeNow = (secret) => twoStep.codeAt(secret, twoStep.currentStep());

  test('the codes match the official examples (RFC 6238)', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    assert.deepEqual([1, 37037036, 41152263].map((step) => twoStep.codeAt(secret, step)), ['287082', '081804', '005924']);
  });

  test('after switching on, the password alone is not enough', async () => {
    const { secret, address, confirm, codes, token } = await setUp();
    assert.equal(confirm.status, 200, confirm.text);
    assert.match(address, /^otpauth:\/\/totp\/.+secret=[A-Z2-7]{32}/);
    assert.equal(codes.length, 8);
    assert.equal((await api('GET', '/api/admin-auth/me', { token })).json.data.twoStep, true);

    const without = await logIn();
    assert.deepEqual([without.status, without.json.code], [401, 'two_step']);
    assert.ok(!without.text.includes('token'));
    assert.equal((await logIn('000000')).status, 401);
    const code = codeNow(secret);
    assert.equal((await logIn(code)).status, 200);
    assert.equal((await logIn(code)).status, 401, 'the same code worked twice');
  });

  test('a recovery code works once, however it is typed', async () => {
    const { codes } = await setUp();
    assert.equal((await logIn(codes[0].toLowerCase().replace('-', ' '))).status, 200);
    assert.equal((await logIn(codes[0])).status, 401);
    const both = await Promise.all([logIn(codes[1]), logIn(codes[1])]);
    assert.deepEqual(both.map(({ status }) => status).sort(), [200, 401]);
  });

  test('a wrong code does not switch it on, and nobody sees the secret in the database', async () => {
    await db.seed('admins', { email: EMAIL, role: 'staff', password_hash: passwordHash });
    const { token } = (await logIn()).json.data;
    assert.equal((await api('POST', '/api/admin-auth/two-step/start', { token, body: { currentPassword: 'wrong' } })).status, 401);
    const { secret } = (await api('POST', '/api/admin-auth/two-step/start', { token, body: { currentPassword: PASSWORD } })).json.data;
    assert.equal((await api('POST', '/api/admin-auth/two-step/confirm', { token, body: { code: '12' } })).status, 400);
    assert.equal((await logIn()).status, 200);
    assert.ok(!JSON.stringify(await db.rows('admins')).includes(secret));
  });

  test('it goes off with the password, or by the owner', async () => {
    const { token } = await setUp();
    assert.equal((await api('POST', '/api/admin-auth/two-step/off', { token, body: { currentPassword: 'wrong' } })).status, 401);
    assert.equal((await logIn()).status, 401);
    assert.equal((await api('PUT', '/api/admin-users/2', { token: owner, body: { twoStepOff: true } })).status, 200);
    assert.equal((await logIn()).status, 200);
  });

  test('the owner list never shows secrets', async () => {
    const { secret, codes } = await setUp();
    const { json, text } = await api('GET', '/api/admin-users', { token: owner });
    assert.equal(json.data[1].two_step_on, true);
    assert.ok(![secret, codes[0], 'recovery', 'secret'].some((word) => text.includes(word)));
  });
});

describe('activity log', () => {
  const activity = async () => (await api('GET', '/api/monitor/activity', { token: owner })).json.data;

  test('shows who changed what, without values', async () => {
    await api('POST', '/api/categories', { token: owner, body: { name: 'Tea', slug: 'tea' } });
    await api('PUT', '/api/categories/1', { token: owner, body: { name: 'Green tea', status: 'inactive' } });
    await api('DELETE', '/api/categories/1', { token: owner });
    const list = await activity();
    assert.deepEqual(list.map(({ action }) => action), ['Deleted', 'Changed', 'Added']);
    assert.equal(list[1].subject, 'categories #1 "Green tea"');
    assert.equal(list[1].details, 'name, status');
    assert.equal(list[0].admin_email, 'admin@shop.test');
  });

  test('logs logins, but never a password', async () => {
    await db.seed('admins', { email: EMAIL, role: 'staff', password_hash: passwordHash });
    await logIn();
    await api('POST', '/api/admin-users', { token: owner, body: { email: 'n@shop.test', password: PASSWORD, role: 'staff' } });
    const list = await activity();
    assert.deepEqual(list.map(({ action }) => action), ['Added', 'Logged in']);
    assert.ok(!JSON.stringify(list).includes('password') && !JSON.stringify(list).includes(PASSWORD));
  });

  test('refused changes, reading and shoppers are not logged', async () => {
    await api('POST', '/api/categories', { token: owner, body: {} });
    await api('GET', '/api/categories', { token: owner });
    await api('POST', '/api/contact/messages', { body: { name: 'A', email: 'a@b.test', subject: 'Hi', message: 'Hi' } });
    assert.equal((await activity()).length, 0);
    assert.equal((await api('GET', '/api/monitor/activity')).status, 401);
  });

  test('comes in pages', async () => {
    for (let i = 0; i < 5; i += 1) await api('POST', '/api/categories', { token: owner, body: { name: `C${i}` } });
    const page = await api('GET', '/api/monitor/activity?limit=2&offset=2', { token: owner });
    assert.deepEqual(page.json.data.map(({ subject }) => subject), ['categories #3 "C2"', 'categories #2 "C1"']);
  });
});

describe('errors', () => {
  test('internal text is replaced, useful text stays', () => {
    assert.equal(clean('Name is required'), 'Name is required');
    assert.equal(clean('Database error: duplicate key value violates unique constraint "x"'), 'This name, code or number is already in use.');
    assert.equal(clean('Database error: update or delete on table "a" violates foreign key constraint "b"'), 'This is still used somewhere else, so it cannot be removed.');
    for (const text of ['Database error: relation "x" does not exist', "Cannot read properties of undefined (reading 'a')", 'fetch failed', 'Missing required env var: KEY']) {
      assert.equal(clean(text), 'Something went wrong. Please try again.', text);
    }
  });

  test('a double coupon code gives a readable answer', async () => {
    const body = { code: 'TEN', discountType: 'fixed', discountValue: 1, expiryDate: '2099-01-01' };
    await api('POST', '/api/coupons', { token: owner, body });
    const { status, json } = await api('POST', '/api/coupons', { token: owner, body });
    assert.ok(status >= 400);
    assert.equal(json.error, 'This name, code or number is already in use.');
  });

  test('broken JSON is a 400, not a server error', async () => {
    const response = await fetch(`http://127.0.0.1:${port()}/api/orders`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":'
    });
    assert.equal(response.status, 400);
    assert.equal((await db.rows('problems')).length, 0);
  });

  test('a server error is remembered once with a count, mailed once, and can be closed', async () => {
    await db.seed('store_settings', smtp);
    await sql('alter table faqs rename to faqs_away');
    try {
      for (let i = 0; i < 3; i += 1) {
        const { status, text } = await api('GET', '/api/faqs');
        assert.equal(status, 500);
        assert.ok(!/faqs|relation/.test(text), text);
      }
    } finally {
      await sql('alter table faqs_away rename to faqs');
    }
    const problems = (await api('GET', '/api/monitor/problems', { token: owner })).json.data;
    assert.deepEqual(problems.map(({ times }) => times), [3]);
    await scheduler();
    await scheduler();
    assert.equal(mails.length, 1);
    assert.match(mails[0].subject, /^Shop alert: /);
    await api('DELETE', '/api/monitor/problems', { token: owner, body: { key: problems[0].key } });
    assert.equal((await db.rows('problems')).length, 0);
  });

  test('the health check notices a database that is down', async () => {
    assert.equal((await api('GET', '/api/health')).status, 200);
    await sql('alter table store_settings rename to away');
    try {
      assert.equal((await api('GET', '/api/health')).status, 503);
    } finally {
      await sql('alter table away rename to store_settings');
    }
  });

  test('protective headers are on every answer, and private answers are not stored', async () => {
    const read = (url, headers) => fetch(`http://127.0.0.1:${port()}${url}`, { headers });
    const open = await read('/api/categories');
    assert.equal(open.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(open.headers.get('x-powered-by'), null);
    const closed = await read('/api/customers', { Authorization: `Bearer ${owner}` });
    assert.equal(closed.headers.get('cache-control'), 'no-store');
  });
});

describe('emails', () => {
  const order = { id: 1, order_code: '1001', customer_name: '<img src=x onerror=alert(1)>', customer_email: 'a@b.test', address_street: '<b>x</b>', total_amount: 5 };

  test('customer text can never act as HTML', () => {
    const items = [{ product_name: '<script>1</script>', quantity: 1 }];
    const settings = { store_name: 'A & B' };
    for (const name of ['buildInvoiceHtml', 'buildOrderEmail', 'buildOrderCancellationEmail', 'buildPaymentFailedEmail', 'buildOrderRefundEmail', 'buildOrderStatusUpdateEmail', 'buildOwnerNewOrderEmail']) {
      const html = EmailService[name]({ order, items, payment: {}, settings, status: 'Confirmed', note: '<a href="//bad">click</a>' });
      assert.ok(!/<img src=x|<script>1|<b>x|<a href="\/\/bad/.test(html), name);
      assert.ok(html.includes('&lt;img src=x'), name);
    }
  });

  const queue = async (over = {}) => {
    await db.seed('orders', {
      id: 1, order_number: '1001', order_code: '1001', customer_name: 'A', customer_email: 'a@b.test', customer_phone: '1',
      address_street: 'S', address_country: 'BE', subtotal: 5, total_amount: 5, status: 'pending'
    });
    await db.seed('email_jobs', { order_id: 1, job_type: 'status_update', payload: { status: 'Confirmed' }, ...over });
  };

  test('two runs at the same time send one email', async () => {
    await db.seed('store_settings', smtp);
    await queue();
    await Promise.all([EmailQueueService.process(), EmailQueueService.process(), EmailQueueService.process()]);
    assert.equal(mails.length, 1);
  });

  test('an email left halfway by a stopped server is sent later', async () => {
    await db.seed('store_settings', smtp);
    await queue({ status: 'processing', updated_at: new Date(Date.now() - 5 * 60000).toISOString() });
    await EmailQueueService.process();
    assert.equal(mails.length, 0);
    await sql("update email_jobs set updated_at = now() - interval '20 minutes'");
    await EmailQueueService.process();
    assert.equal(mails.length, 1);
  });

  test('after five failures the owner sees it in the problem list', async () => {
    await db.seed('store_settings', { id: 1, store_name: 'Shop' });
    await queue();
    for (let i = 0; i < 6; i += 1) {
      await EmailQueueService.process();
      await sql("update email_jobs set next_attempt_at = now() - interval '1 minute'");
    }
    const [job] = await db.rows('email_jobs');
    assert.deepEqual([job.status, job.attempts], ['failed', 5]);
    assert.match((await db.rows('problems'))[0].title, /email for order #1/);
  });
});
