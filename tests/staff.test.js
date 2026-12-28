// Owner and staff logins, limits on repeated requests, and checks on uploaded images. Runs on a real Postgres.
process.env.TEST_DB = 'postgres';
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { after, before, beforeEach, describe, test } = require('node:test');
const { adminToken: owner, api, db, port, start, stop } = require('./helpers/testApp');
const { AdminsService } = require('../services/adminsService');
const { readAddress } = require('../middleware/rateLimit');

const PASSWORD = 'correct horse 1';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);
const logIn = (email, password = PASSWORD) => api('POST', '/api/admin-auth/login', { body: { email, password } });
const tokenOf = async (email, password) => (await logIn(email, password)).json.data.token;
const addLogin = async (email, role) => (await db.seed('admins', { email, role, password_hash: passwordHash }))[0];
const repeat = async (count, work) => {
  const answers = [];
  for (let i = 0; i < count; i += 1) answers.push((await work(i)).status);
  return answers;
};

before(async () => {
  await db.ready;
  await start();
});
after(stop);
beforeEach(async () => {
  await db.reset();
  AdminsService.forgetSessions();
});

describe('owner and staff', () => {
  const OWNER_ONLY = [
    ['PUT', '/api/settings', { store_name: 'Hacked' }],
    ['PUT', '/API/Settings/', { store_name: 'Hacked' }],
    ['POST', '/api/settings/test-smtp', {}],
    ['POST', '/api/worldline/refund', { orderId: 1 }],
    ['POST', '/Api/Worldline/Refund/', { orderId: 1 }],
    ['POST', '/api/shipping-rates', {}],
    ['PUT', '/api/shipping-rates/1', {}],
    ['POST', '/api/delivery-zones', {}],
    ['PUT', '/api/delivery-zones/1', {}],
    ['GET', '/api/admin-users'],
    ['POST', '/api/admin-users', { email: 'x@shop.test', password: PASSWORD, role: 'owner' }],
    ['PUT', '/api/admin-users/1', { role: 'staff' }],
    ['DELETE', '/api/admin-users/1'],
    ['POST', '/api/preview-links', {}],
    ['DELETE', '/api/preview-links']
  ];

  for (const [method, url, body] of OWNER_ONLY) {
    test(`staff are refused: ${method} ${url}`, async () => {
      await addLogin('staff@shop.test', 'staff');
      const { status, json } = await api(method, url, { token: await tokenOf('staff@shop.test'), body });
      assert.equal(status, 403);
      assert.equal(json.error, 'Only the shop owner can do this');
      assert.equal((await db.rows('admins')).length, 2);
    });
  }

  test('nobody without a login reaches the logins', async () => {
    for (const [method, url, body] of OWNER_ONLY) {
      assert.equal((await api(method, url, { body })).status, 401, `${method} ${url}`);
    }
  });

  test('staff still do the daily work', async () => {
    await addLogin('staff@shop.test', 'staff');
    const token = await tokenOf('staff@shop.test');
    for (const url of ['/api/orders', '/api/products', '/api/customers', '/api/coupons', '/api/payments']) {
      assert.equal((await api('GET', url, { token })).status, 200, url);
    }
    const category = await api('POST', '/api/categories', { token, body: { name: 'Rice', slug: 'rice' } });
    assert.ok(category.status < 300, category.text);
    assert.equal((await api('GET', '/api/admin-auth/me', { token })).json.data.role, 'staff');
  });

  test('staff do not see the email server settings', async () => {
    await db.seed('store_settings', { id: 1, store_name: 'Shop', smtp_host: 'mail.shop.test', smtp_password: 'saved-password' });
    await addLogin('staff@shop.test', 'staff');
    const { json, text } = await api('GET', '/api/settings', { token: await tokenOf('staff@shop.test') });
    assert.equal(json.data.store_name, 'Shop');
    assert.ok(!text.includes('smtp') && !text.includes('mail.shop.test'));
  });

  test('the owner adds a staff login, which can log in; passwords are never sent back', async () => {
    const body = { email: ' New@Shop.test ', password: PASSWORD, role: 'staff' };
    const added = await api('POST', '/api/admin-users', { token: owner, body });
    assert.equal(added.status, 201);
    assert.equal(added.json.data.email, 'new@shop.test');
    const list = await api('GET', '/api/admin-users', { token: owner });
    assert.deepEqual(list.json.data.map(({ role }) => role), ['owner', 'staff']);
    assert.ok(!(added.text + list.text).includes('password'));
    assert.equal((await logIn('new@shop.test')).json.data.admin.role, 'staff');
    assert.equal((await api('POST', '/api/admin-users', { token: owner, body })).status, 400, 'same email twice');
  });

  test('a wrong role, email or short password is refused', async () => {
    const good = { email: 'a@shop.test', password: PASSWORD, role: 'staff' };
    for (const bad of [{ role: 'boss' }, { role: undefined }, { email: 'nope' }, { password: 'short' }, { password: 'x'.repeat(80) }, { password: { a: 1 } }]) {
      assert.equal((await api('POST', '/api/admin-users', { token: owner, body: { ...good, ...bad } })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await db.rows('admins')).length, 1);
  });

  test('removing a login, changing its role or its password ends its session', async () => {
    const { id } = await addLogin('staff@shop.test', 'staff');
    const url = `/api/admin-users/${id}`;
    const isIn = async (token) => (await api('GET', '/api/orders', { token })).status === 200;

    const first = await tokenOf('staff@shop.test');
    assert.ok(await isIn(first));
    assert.equal((await api('PUT', url, { token: owner, body: { password: 'another long one' } })).status, 200);
    assert.ok(!(await isIn(first)));

    const second = await tokenOf('staff@shop.test', 'another long one');
    assert.equal((await api('PUT', url, { token: owner, body: { role: 'owner' } })).status, 200);
    assert.ok(!(await isIn(second)));

    const third = await tokenOf('staff@shop.test', 'another long one');
    assert.ok(await isIn(third));
    assert.equal((await api('DELETE', url, { token: owner })).status, 200);
    assert.ok(!(await isIn(third)));
  });

  test('changing your own password needs the current one and ends the old session', async () => {
    await addLogin('staff@shop.test', 'staff');
    const token = await tokenOf('staff@shop.test');
    const change = (currentPassword, newPassword) =>
      api('POST', '/api/admin-auth/change-credentials', { token, body: { currentPassword, newEmail: 'me@shop.test', newPassword } });
    assert.equal((await change('wrong', 'another long one')).status, 401);
    assert.equal((await change(PASSWORD, 'short')).status, 400);
    assert.equal((await change(PASSWORD, 'another long one')).status, 200);
    assert.equal((await api('GET', '/api/orders', { token })).status, 401);
    assert.equal((await logIn('me@shop.test', 'another long one')).json.data.admin.role, 'staff');
  });

  test('the shop always keeps an owner', async () => {
    assert.equal((await api('DELETE', '/api/admin-users/1', { token: owner })).status, 400);
    assert.equal((await api('PUT', '/api/admin-users/1', { token: owner, body: { role: 'staff' } })).status, 400);
    const pg = await db.ready;
    await assert.rejects(pg.query('delete from admins'), /at least one owner/);
    await assert.rejects(pg.query("update admins set role = 'staff'"), /at least one owner/);
  });

  test('a token from before this change no longer works', async () => {
    const jwt = require('jsonwebtoken');
    const old = jwt.sign({ id: 1, email: 'admin@shop.test', role: 'admin' }, process.env.JWT_SECRET);
    assert.equal((await api('GET', '/api/orders', { token: old })).status, 401);
  });
});

describe('limits', () => {
  test('admin login stops after 10 wrong tries, also for the right password, and opens again later', async () => {
    await addLogin('staff@shop.test', 'staff');
    assert.deepEqual(await repeat(10, () => logIn('staff@shop.test', 'wrong')), Array(10).fill(401));
    const blocked = await fetch(`http://127.0.0.1:${port()}/api/admin-auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@shop.test', password: PASSWORD })
    });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 800);
    assert.match((await blocked.json()).error, /try again in 15 minutes/);

    await (await db.ready).query("update rate_limits set resets_at = now() - interval '1 second'");
    assert.equal((await logIn('staff@shop.test')).status, 200);
  });

  test('tries sent all at once are counted too', async () => {
    const answers = await Promise.all(Array.from({ length: 25 }, () => logIn('admin@shop.test', 'wrong')));
    assert.equal(answers.filter(({ status }) => status === 401).length, 10);
  });

  test('a correct login clears the earlier mistakes', async () => {
    await addLogin('staff@shop.test', 'staff');
    for (let round = 0; round < 3; round += 1) {
      await repeat(8, () => logIn('staff@shop.test', 'wrong'));
      assert.equal((await logIn('staff@shop.test')).status, 200);
    }
  });

  test('a made-up address header does not get around the limit', async () => {
    const guess = (i) =>
      api('POST', '/api/admin-auth/login', {
        body: { email: 'admin@shop.test', password: 'wrong' },
        headers: { 'X-Forwarded-For': `9.9.9.${i}`, 'X-Real-IP': `9.9.9.${i}` }
      });
    assert.equal((await repeat(12, guess)).at(-1), 429);
  });

  const LIMITED = [
    ['orders for one email', 10, 'POST', '/api/orders', { customer_email: 'a@b.test' }],
    ['guest codes for one email', 5, 'POST', '/api/guest-orders/request-otp', { email: 'a@b.test' }],
    ['guest code guesses', 15, 'POST', '/api/guest-orders/verify', { email: 'a@b.test', code: '000000' }],
    ['coupon guesses', 30, 'POST', '/api/coupons/validate', { code: 'GUESS', subtotal: 10 }],
    ['contact messages', 10, 'POST', '/api/contact/messages', {}],
    ['support tickets', 10, 'POST', '/api/support/tickets', {}]
  ];
  for (const [title, limit, method, url, body] of LIMITED) {
    test(`${title}: ${limit} are answered, the next one is refused`, async () => {
      const answers = await repeat(limit + 1, () => api(method, url, { body }));
      assert.ok(!answers.slice(0, limit).includes(429), answers.join());
      assert.equal(answers.at(-1), 429);
    });
  }

  test('browsing and admin work are not limited', async () => {
    assert.ok((await repeat(60, () => api('GET', '/api/categories'))).every((status) => status === 200));
    const messages = await repeat(20, () => api('POST', '/api/contact/messages', { token: owner, body: {} }));
    assert.ok(!messages.includes(429));
  });

  test('addresses and emails are not stored in readable form, and old counts are removed', async () => {
    await logIn('person@shop.test', 'wrong');
    const saved = JSON.stringify(await db.rows('rate_limits'));
    assert.ok(!saved.includes('person') && !saved.includes('127.0.0.1'));
    await (await db.ready).query("update rate_limits set resets_at = now() - interval '1 second'");
    await api('POST', '/api/orders/email-queue/process', { headers: { 'X-Cron-Key': 'test-cron-key' } });
    assert.equal((await db.rows('rate_limits')).length, 0);
  });

  test('one home internet line counts as one visitor', () => {
    const read = (remoteAddress) => readAddress({ headers: {}, socket: { remoteAddress } });
    assert.equal(read('::ffff:1.2.3.4'), '1.2.3.4');
    assert.equal(read('2001:db8:1:2:aaaa::1'), read('2001:0db8:0001:2:bbbb:1:2:3'));
    assert.notEqual(read('2001:db8:1:2::1'), read('2001:db8:1:3::1'));
    process.env.VERCEL = '1';
    try {
      assert.equal(readAddress({ headers: { 'x-real-ip': '5.6.7.8' }, socket: { remoteAddress: '10.0.0.1' } }), '5.6.7.8');
    } finally {
      delete process.env.VERCEL;
    }
  });
});

describe('uploaded images', () => {
  const ROUTES = [
    '/api/storage', '/api/about-story/upload', '/api/categories/upload', '/api/founders/upload', '/api/leadership/upload',
    '/api/products/upload-main', '/api/products/upload-gallery', '/api/special-categories/upload',
    '/api/special-products/upload-main', '/api/special-subcategories/upload', '/api/subcategories/upload'
  ];
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const images = {
    jpg: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]),
    png,
    gif: Buffer.from('GIF89a and the rest'),
    webp: Buffer.from('RIFF\0\0\0\0WEBPVP8 and the rest'),
    avif: Buffer.from('\0\0\0\x1cftypavif\0\0\0\0avifmif1')
  };
  const send = async (url, content, { name = 'photo.png', type = 'image/png', token = owner, fields = {} } = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    form.append('file', new Blob([content], { type }), name);
    const response = await fetch(`http://127.0.0.1:${port()}${url}`, {
      method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form
    });
    return { status: response.status, json: await response.json() };
  };

  for (const url of ROUTES) {
    test(`${url} takes an image and refuses a web page dressed as one`, async () => {
      const fields = { fileName: '../../My Phöto (1).html', contentType: 'text/html' };
      const good = await send(url, png, { fields });
      assert.equal(good.status, 200, JSON.stringify(good.json));
      assert.match(good.json.data.path, /^[\w/-]+\/\d+-my-pho-?to-1-[0-9a-f]{8}\.png$/);

      const bad = await send(url, '<html><script>alert(1)</script></html>', { fields: { contentType: 'image/png' } });
      assert.equal(bad.status, 415);
      assert.equal([...db.files.keys()].length, 1);
      assert.equal((await send(url, png, { token: null })).status, 401);
    });
  }

  for (const [extension, content] of Object.entries(images)) {
    test(`a real ${extension} is saved as ${extension}, whatever its name says`, async () => {
      const { status, json } = await send('/api/categories/upload', content, { name: 'photo.exe', type: 'application/x-thing' });
      assert.equal(status, 200);
      assert.ok(json.data.path.endsWith(`.${extension}`), json.data.path);
    });
  }

  test('SVG, empty, too large and unreadable uploads get a clear answer', async () => {
    const url = '/api/products/upload-main';
    assert.equal((await send(url, '<svg xmlns="http://www.w3.org/2000/svg"/>', { type: 'image/svg+xml' })).status, 415);
    assert.equal((await send(url, '')).status, 415);
    const large = await send(url, Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]));
    assert.equal(large.status, 413);
    assert.match(large.json.error, /4 MB/);
    const form = new FormData();
    form.append('file', new Blob([png]), 'a.png');
    form.append('file', new Blob([png]), 'b.png');
    const two = await fetch(`http://127.0.0.1:${port()}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${owner}` }, body: form });
    assert.equal(two.status, 400);
    assert.equal(db.files.size, 0);
  });

  test('images only go into the folders of the shop', async () => {
    for (const folder of ['hero-folder', 'trends', 'settings/logo', 'special-categories/12', 'homepage-sections']) {
      const { status, json } = await send('/api/storage', png, { fields: { folder } });
      assert.equal(status, 200, folder);
      assert.ok(json.data.path.startsWith(`${folder}/`));
    }
    for (const folder of ['trash', '../products', 'trends/../trash', 'other', 'products', 'hero-folder//x']) {
      assert.equal((await send('/api/storage', png, { fields: { folder } })).status, 400, folder);
    }
  });
});
