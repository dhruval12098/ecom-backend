// In-memory stand-in for the supabase-js query builder. Test use only.
// Each query waits a few ms, then runs atomically, so races interleave the way
// separate HTTP calls to PostgREST do.
const tables = {};
const seq = {};
const control = { latencyMs: 3, failNext: null, log: [] };

// The login behind adminToken.
const owner = { id: 1, email: 'admin@shop.test', role: 'owner', session_version: 1, password_hash: '' };

function reset() {
  for (const k of Object.keys(tables)) delete tables[k];
  for (const k of Object.keys(seq)) delete seq[k];
  control.failNext = null;
  control.log.length = 0;
  files.clear();
  contents.clear();
  logins.clear();
  deletedUsers.length = 0;
  seed('admins', [owner]);
}
function table(name) {
  if (!tables[name]) tables[name] = [];
  return tables[name];
}
function seed(name, rows) {
  for (const r of rows) {
    const id = r.id ?? (seq[name] = (seq[name] || 0) + 1);
    seq[name] = Math.max(seq[name] || 0, Number(id));
    table(name).push({ created_at: new Date().toISOString(), ...r, id });
  }
}
const same = (a, b) => String(a) === String(b);
const likeToRe = (p) => {
  const source = String(p).replace(/\\([\s\S])|([%_])|([.*+?^${}()|[\]])/g, (_, literal, wildcard, special) => {
    if (literal) return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (wildcard) return wildcard === '%' ? '.*' : '.';
    return '\\' + special;
  });
  return new RegExp('^' + source + '$', 'i');
};

class Query {
  constructor(name) {
    this.name = name;
    this.op = 'select';
    this.filters = [];
    this.mode = 'many';
    this.returning = false;
  }
  select() { if (this.op !== 'select') this.returning = true; return this; }
  insert(v) { this.op = 'insert'; this.values = v; return this; }
  update(v) { this.op = 'update'; this.values = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.filters.push((r) => same(r[c], v)); return this; }
  neq(c, v) { this.filters.push((r) => !same(r[c], v)); return this; }
  in(c, vs) { this.filters.push((r) => vs.some((v) => same(r[c], v))); return this; }
  lte(c, v) { this.filters.push((r) => r[c] <= v); return this; }
  gte(c, v) { this.filters.push((r) => r[c] >= v); return this; }
  ilike(c, v) { const re = likeToRe(v); this.filters.push((r) => re.test(String(r[c] ?? ''))); return this; }
  or(expr) {
    const parts = String(expr).split(',').map((p) => p.match(/^(\w+)\.eq\.(.*)$/)).filter(Boolean);
    this.filters.push((r) => parts.some((m) => same(r[m[1]], m[2])));
    return this;
  }
  order(c, o = {}) { (this.sorts ||= []).push({ c, asc: o.ascending !== false }); return this; }
  limit(n) { this.max = n; return this; }
  range(from, to) { this.from = from; this.max = to - from + 1; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  then(res, rej) { return this._run().then(res, rej); }

  async _run() {
    await new Promise((r) => setTimeout(r, control.latencyMs));
    control.log.push(`${this.op}:${this.name}`);
    if (control.failNext && control.failNext(this)) {
      return { data: null, error: { code: '08006', message: 'simulated database outage' } };
    }
    const match = (r) => this.filters.every((f) => f(r));
    let rows;
    if (this.op === 'insert') {
      const list = Array.isArray(this.values) ? this.values : [this.values];
      rows = list.map((v) => {
        const id = v.id ?? (seq[this.name] = (seq[this.name] || 0) + 1);
        const row = { created_at: new Date().toISOString(), ...JSON.parse(JSON.stringify(v)), id };
        table(this.name).push(row);
        return row;
      });
    } else if (this.op === 'update') {
      rows = table(this.name).filter(match);
      rows.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(this.values))));
    } else if (this.op === 'delete') {
      rows = table(this.name).filter(match);
      tables[this.name] = table(this.name).filter((r) => !match(r));
    } else {
      rows = table(this.name).filter(match);
      // Sorting is stable, so applying the last sort first gives the same order as SQL.
      for (const { c, asc } of [...(this.sorts || [])].reverse()) {
        rows = [...rows].sort((a, b) => (a[c] > b[c] ? 1 : a[c] < b[c] ? -1 : 0) * (asc ? 1 : -1));
      }
      if (this.max) rows = rows.slice(this.from || 0, (this.from || 0) + this.max);
    }
    const copy = JSON.parse(JSON.stringify(rows));
    if (this.op !== 'select' && !this.returning) return { data: null, error: null };
    if (this.mode === 'single') {
      return copy.length === 1
        ? { data: copy[0], error: null }
        : { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
    }
    if (this.mode === 'maybe') {
      if (copy.length > 1) return { data: null, error: { code: 'PGRST116', message: 'multiple rows returned' } };
      return { data: copy[0] || null, error: null };
    }
    return { data: copy, error: null };
  }
}

// Files in the image bucket, and login tokens Supabase would accept.
const files = new Map();
const contents = new Map();
const logins = new Map();
const deletedUsers = [];

const bucket = {
  async list(folder, { limit = 100, offset = 0 } = {}) {
    const inFolder = [...files.keys()]
      .filter((path) => path.startsWith(folder ? `${folder}/` : ''))
      .map((path) => ({ id: path, name: path.slice(folder ? folder.length + 1 : 0), created_at: files.get(path) }))
      .filter((file) => !file.name.includes('/'));
    return { data: inFolder.slice(offset, offset + limit), error: null };
  },
  async move(from, to) {
    // The real service refuses these characters too.
    if (!/^[\w/!.*'() &$@=;:+,?-]+$/.test(to)) return { data: null, error: { message: `Invalid key: ${to}` } };
    if (!files.has(from) || files.has(to)) return { data: null, error: { message: 'Object not found' } };
    files.set(to, files.get(from));
    files.delete(from);
    contents.set(to, contents.get(from));
    contents.delete(from);
    return { data: {}, error: null };
  },
  async upload(path, content) {
    contents.set(path, content);
    files.set(path, new Date().toISOString());
    return { data: { path }, error: null };
  },
  getPublicUrl: (path) => ({ data: { publicUrl: `${process.env.FILES_URL || 'https://store.test'}/storage/v1/object/public/ecommerce/${path}` } })
};

const auth = {
  async getUser(token) {
    if (token === 'login-service-down') return { data: null, error: { status: 503, message: 'unavailable' } };
    const user = logins.get(token);
    return user ? { data: { user }, error: null } : { data: null, error: { status: 403, message: 'invalid token' } };
  },
  admin: {
    async deleteUser(id) {
      const tokens = [...logins].filter(([, user]) => user.id === id).map(([token]) => token);
      tokens.forEach((token) => logins.delete(token));
      deletedUsers.push(id);
      return { data: {}, error: null };
    }
  }
};

// The limits themselves are tested on the real Postgres (staff.test.js).
const rpc = async () => ({ data: 0, error: null });

seed('admins', [owner]);
const createClient = () => ({ from: (name) => new Query(name), storage: { from: () => bucket }, auth, rpc });
module.exports = { owner, createClient, reset, seed, table, contents, control, files, logins, deletedUsers };
