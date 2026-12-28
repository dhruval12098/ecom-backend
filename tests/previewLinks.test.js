// The private link with which only the owner sees the closed shop. Runs on a real Postgres.
process.env.TEST_DB = 'postgres';
process.env.WORLDLINE_RETURN_URL = 'https://shop.test/checkout/confirmation';
const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const { adminToken: owner, api, db, start, stop } = require('./helpers/testApp');
const { AdminsService } = require('../services/adminsService');

const ROUTE = '/api/preview-links';
const makeCode = async () => {
  const { status, json } = await api('POST', ROUTE, { token: owner, body: {} });
  assert.equal(status, 201);
  const [address, code] = json.data.link.split('#');
  assert.equal(address, 'https://shop.test/preview');
  return code;
};
const open = (code) => api('POST', `${ROUTE}/open`, { body: { code } });
const check = async (pass) => (await api('GET', `${ROUTE}/check`, { headers: { 'X-Preview-Pass': pass } })).json.data.isValid;
const openNew = async () => (await open(await makeCode())).json.data.pass;
const change = async (values) => {
  const { createAdminClient } = require('../supabase/config/supabaseClient');
  const { error } = await createAdminClient().from('preview_links').update(values).gt('id', 0);
  assert.equal(error, null);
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

test('a link opens one browser, and only once', async () => {
  const code = await makeCode();
  const { status, json } = await open(code);
  assert.equal(status, 200);
  assert.equal(await check(json.data.pass), true);
  assert.equal((await open(code)).status, 404);
  assert.equal(await check(json.data.pass), true);
});

test('two people who open the same link at the same moment: one gets in', async () => {
  const code = await makeCode();
  const answers = await Promise.all([open(code), open(code), open(code)]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 404, 404]);
});

test('guesses, the link itself and empty values do not open the shop', async () => {
  const code = await makeCode();
  for (const wrong of ['', 'x', 'A'.repeat(43), `${code}x`, code]) assert.equal(await check(wrong), false);
  for (const wrong of ['', 'x', 'A'.repeat(43), { a: 1 }, null]) assert.equal((await open(wrong)).status, 404);
  const pass = (await open(code)).json.data.pass;
  assert.equal((await open(pass)).status, 404);
});

test('the codes are not stored', async () => {
  const code = await makeCode();
  assert.ok(!JSON.stringify(await db.rows('preview_links')).includes(code));
  const { pass } = (await open(code)).json.data;
  assert.ok(!JSON.stringify(await db.rows('preview_links')).includes(pass));
});

test('an old link and an old preview stop working', async () => {
  const code = await makeCode();
  await change({ ends_at: '2020-01-01T00:00:00Z' });
  assert.equal((await open(code)).status, 404);
  const pass = await openNew();
  await change({ ends_at: '2020-01-01T00:00:00Z' });
  assert.equal(await check(pass), false);
});

test('close all: every link and preview stops', async () => {
  const pass = await openNew();
  const code = await makeCode();
  assert.equal((await api('DELETE', ROUTE, { token: owner })).status, 200);
  assert.equal(await check(pass), false);
  assert.equal((await open(code)).status, 404);
});

test('the preview ends when the owner changes the password, becomes staff or is removed', async () => {
  const { createAdminClient } = require('../supabase/config/supabaseClient');
  const admins = () => createAdminClient().from('admins');
  const save = async (query) => assert.equal((await query).error, null);
  // The database never lets the last owner go.
  await db.seed('admins', { email: 'second@shop.test', role: 'owner', password_hash: 'x' });
  const pass = await openNew();
  await save(admins().update({ role: 'staff' }).eq('id', 1));
  assert.equal(await check(pass), false);
  await save(admins().update({ role: 'owner' }).eq('id', 1));
  assert.equal(await check(pass), true);
  await save(admins().update({ session_version: 2 }).eq('id', 1));
  assert.equal(await check(pass), false);
  await save(admins().delete().eq('id', 1));
  assert.equal(await check(pass), false);
  assert.equal((await db.rows('preview_links')).length, 0);
});

test('the activity log shows that a link was made, without the link', async () => {
  const code = await makeCode();
  const log = await db.rows('admin_activity');
  assert.equal(log[0].action, 'Made a private shop link');
  assert.ok(!JSON.stringify(log).includes(code));
});
