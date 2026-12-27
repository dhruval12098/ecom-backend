// Runs the real backend against an in-memory database. No .env is read and nothing leaves this machine.
const fs = require('fs');
const Module = require('module');
const net = require('net');
const os = require('os');
const path = require('path');

process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), 'ecom-test-')));
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test',
  SUPABASE_SERVICE_ROLE_KEY: 'test',
  JWT_SECRET: 'test-only-secret',
  EMAIL_QUEUE_CRON_KEY: 'test-cron-key',
  CATALOG_CACHE_SECONDS: process.env.CATALOG_CACHE_SECONDS || '0'
});

const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = (options && typeof options === 'object' && options.host) || '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error(`Blocked connection to ${host}`);
  return realConnect.apply(this, args);
};

// Set TEST_DB=postgres before loading this file to use a real in-memory Postgres.
const db = process.env.TEST_DB === 'postgres' ? require('./pgSupabase') : require('./fakeSupabase');
const mails = [];
const transports = [];
const realLoad = Module._load;
Module._load = function load(id, ...rest) {
  if (id === '@supabase/supabase-js') return { createClient: db.createClient };
  if (id === 'nodemailer') {
    return {
      createTransport: (options) => {
        transports.push(options);
        return { verify: async () => true, sendMail: async (mail) => mails.push(mail) };
      }
    };
  }
  return realLoad.call(this, id, ...rest);
};

const app = require('../../app');
const { signAdminToken } = require('../../middleware/auth');

let server;
const start = ({ port: number = 0 } = {}) =>
  new Promise((resolve) => {
    server = app.listen(number, number ? undefined : '127.0.0.1', resolve);
    // On a slow computer the server must not close a connection at the moment a test uses it again.
    server.keepAliveTimeout = 120_000;
  });
const stop = () => new Promise((resolve) => {
  server.close(resolve);
  server.closeAllConnections();
});

const api = async (method, url, { body, token, orderToken, headers = {} } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(orderToken ? { 'X-Order-Token': orderToken } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not JSON, for example a PDF.
  }
  return { status: response.status, json, text };
};

const adminToken = signAdminToken({ id: 1, email: 'admin@shop.test', session_version: 1 });

const login = (token, { id, email, confirmed = true, metadata = {} }) =>
  db.logins.set(token, {
    id,
    email,
    email_confirmed_at: confirmed ? '2026-01-01T00:00:00Z' : null,
    user_metadata: metadata
  });

const port = () => server.address().port;

module.exports = { app, adminToken, api, db, login, mails, port, start, stop, transports };
