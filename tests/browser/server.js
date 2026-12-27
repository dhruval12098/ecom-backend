// A complete practice shop for the browser tests: the real backend on an in-memory Postgres, plus stand-ins for
// the Supabase login, the picture storage, the Worldline payment page and the mail server. Nothing leaves this machine.
//   node tests/browser/server.js <port>     backend on <port>, stand-ins on <port + 1>
const http = require('http');

const PORT = Number(process.argv[2] || 3101);
const SIDE = `http://localhost:${PORT + 1}`;
Object.assign(process.env, { FILES_URL: SIDE, FAKE_PAY_URL: SIDE });

const shop = require('../helpers/shop');
// The bank sends the shopper back to the shop, which runs on the port below this one.
process.env.WORLDLINE_RETURN_URL = `http://localhost:${PORT - 1}/checkout/confirmation`;
const fill = require('./content');
const { db, gateway, mails } = shop;
const { AdminsService } = require('../../services/adminsService');

// ---- Customer login (Supabase) ----
const users = new Map();
const clientUser = ({ password, ...user }) => user;
const createUser = async ({ email, password, data = {} }) => {
  const user = {
    id: `00000000-0000-4000-8000-${String(users.size + 1).padStart(12, '0')}`, aud: 'authenticated', role: 'authenticated',
    email: email.toLowerCase(), email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: data,
    created_at: new Date().toISOString(), identities: [{ id: '1', provider: 'email' }], password
  };
  users.set(user.email, user);
  // Customer rows point at the login table, as in Supabase.
  await shop.sql(`insert into auth.users values ('${user.id}') on conflict do nothing`);
  return user;
};
const createSession = (user) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp: expires, n: Math.random() })}.c2ln`;
  db.logins.set(token, user);
  return { access_token: token, refresh_token: `r-${user.email}`, token_type: 'bearer', expires_in: 3600, expires_at: expires, user: clientUser(user) };
};
const refuse = (status, code, msg) => ({ status, body: { code: status, error_code: code, msg } });
const authRoutes = {
  'POST /auth/v1/signup': async (body) =>
    users.has(body.email.toLowerCase()) ? refuse(422, 'user_already_exists', 'User already registered') : { body: createSession(await createUser(body)) },
  'POST /auth/v1/token': (body, url) => {
    const user = url.searchParams.get('grant_type') === 'password'
      ? [users.get(String(body.email).toLowerCase())].find((item) => item?.password === body.password)
      : users.get(String(body.refresh_token).slice(2));
    return user ? { body: createSession(user) } : refuse(400, 'invalid_credentials', 'Invalid login credentials');
  },
  'POST /auth/v1/recover': () => ({ body: {} }),
  'POST /auth/v1/logout': () => ({ status: 204 }),
  'GET /auth/v1/user': (body, url, token) => (db.logins.has(token) ? { body: clientUser(db.logins.get(token)) } : refuse(403, 'bad_jwt', 'invalid JWT')),
  'PUT /auth/v1/user': (body, url, token) => {
    const user = db.logins.get(token);
    if (!user) return refuse(403, 'bad_jwt', 'invalid JWT');
    Object.assign(user, body.password ? { password: body.password } : {});
    return { body: clientUser(user) };
  }
};

// ---- Things only the tests ask for ----
const reset = async () => {
  users.clear();
  mails.length = 0;
  await fill();
  AdminsService.forgetSessions();
  await createUser({ email: 'asha@mail.test', password: 'Shopper-123', data: { full_name: 'Asha Patel' } });
};
const testRoutes = {
  'POST /test/reset': async () => ({ body: (await reset()) ?? {} }),
  'GET /test/mails': () => ({ body: mails.map(({ to, subject, html }) => ({ to, subject, html })) }),
  'GET /test/rows': async (body, url) => ({ body: await db.rows(url.searchParams.get('table')) }),
  'GET /test/files': () => ({ body: [...db.files.keys()] }),
  'POST /test/sql': async (body) => ({ body: { ok: Boolean(await shop.sql(body.sql)) } }),
  'POST /test/gateway': (body) => ({ body: Object.assign(gateway.state, body) && {} }),
  'POST /test/scheduler': async () => ({ body: (await shop.runScheduler()).json })
};

// ---- The bank's payment page ----
const payPage = (id) => `<!doctype html><title>Test bank</title><h1>Test bank</h1>
  ${['pay', 'decline', 'cancel'].map((choice) => `<form method="post" action="/pay/${id}/${choice}"><button>${choice}</button></form>`).join('')}`;
const finishPayment = (id, choice) => {
  if (choice === 'cancel') gateway.shopperCancels(id);
  else gateway.shopperPays(id, choice === 'pay' ? 'CAPTURED' : 'REJECTED');
  const back = new URL(gateway.state.checkouts[id].input.returnUrl);
  back.searchParams.set('hostedCheckoutId', id);
  return back.href;
};

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
// A plain 800 x 800 picture, in a format that the shop can make smaller.
const picture = Buffer.from('UklGRq4EAABXRUJQVlA4IKIEAACwiQCdASogAyADPm02mUmkIqKhIAgAgA2JaW7hd2EbQAnsA99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIesAA/v/czX+g+Ll+lmAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'base64');
const side = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const url = new URL(req.url, SIDE);
  const reply = (status, body, type = 'application/json') => {
    res.writeHead(status, { ...CORS, 'Content-Type': type });
    res.end(status === 204 ? undefined : Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body ?? {}));
  };
  try {
    if (req.method === 'OPTIONS') return reply(204);
    const [, file] = url.pathname.match(/^\/storage\/v1\/object\/public\/ecommerce\/(.+)$/) || [];
    if (file) {
      const path = decodeURIComponent(file);
      if (path.startsWith('demo/')) return reply(200, picture, 'image/webp');
      return db.contents.has(path) ? reply(200, db.contents.get(path), 'image/png') : reply(404, {});
    }
    const [, id, choice] = url.pathname.match(/^\/pay\/(\d+)(?:\/(\w+))?$/) || [];
    if (id && !choice) return reply(200, payPage(id), 'text/html');
    if (id) {
      res.writeHead(303, { Location: finishPayment(id, choice) });
      return res.end();
    }
    const work = { ...authRoutes, ...testRoutes }[`${req.method} ${url.pathname}`];
    if (!work) return reply(404, { error: `Unknown: ${req.method} ${url.pathname}` });
    const text = Buffer.concat(chunks).toString();
    const { status = 200, body } = await work(text ? JSON.parse(text) : {}, url, String(req.headers.authorization || '').slice(7));
    return reply(status, body);
  } catch (error) {
    console.error(req.method, url.pathname, error);
    return reply(500, { error: error.message });
  }
});

(async () => {
  await db.ready;
  await shop.start({ port: PORT });
  await reset();
  side.listen(PORT + 1, () => console.log(`Practice shop ready on ${PORT}`));
})();
