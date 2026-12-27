// Answers the Supabase calls the backend makes from a real Postgres, so field rules are really applied.
const fake = require('./fakeSupabase');
const { openDatabase } = require('./postgres');

const ready = openDatabase();
const name = (value) => {
  if (!/^\w+$/.test(value)) throw new Error(`Unsupported name: ${value}`);
  return `"${value}"`;
};
const text = (value) => `'${String(typeof value === 'object' ? JSON.stringify(value) : value).replace(/'/g, "''")}'`;
const COMPARE = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike', like: 'like' };
const compare = (column, operator, value) => {
  if (operator === 'is') return `${name(column)} is ${value === null || value === 'null' ? 'null' : value ? 'true' : 'false'}`;
  if (!COMPARE[operator]) throw new Error(`Unsupported filter: ${operator}`);
  return `${name(column)} ${COMPARE[operator]} ${text(value)}`;
};

class Query {
  constructor(table) {
    this.table = name(table);
    this.op = 'select';
    this.columns = '*';
    this.where = [];
    this.sorts = [];
  }
  select(columns = '*', options = {}) {
    this.columns = columns;
    this.count = options.count;
    if (this.op !== 'select') this.returning = true;
    return this;
  }
  insert(rows) { return this.write('insert', rows); }
  update(values) { return this.write('update', values); }
  upsert(rows, { onConflict = 'id' } = {}) { this.onConflict = onConflict; return this.write('insert', rows); }
  delete() { return this.write('delete'); }
  write(op, values) { this.op = op; this.values = values; return this; }
  in(column, values) {
    this.where.push(values.length ? `${name(column)} in (${values.map(text).join(',')})` : 'false');
    return this;
  }
  is(column, value) { this.where.push(compare(column, 'is', value)); return this; }
  or(expression) {
    const parts = expression.split(',').map((part) => part.match(/^(\w+)\.(\w+)\.(.*)$/));
    if (parts.includes(null)) throw new Error(`Unsupported filter: ${expression}`);
    this.where.push(`(${parts.map(([, column, operator, value]) => compare(column, operator, value)).join(' or ')})`);
    return this;
  }
  order(column, { ascending = true } = {}) { this.sorts.push(`${name(column)} ${ascending ? 'asc' : 'desc'}`); return this; }
  limit(count) { this.max = count; return this; }
  range(from, to) { this.offset = from; this.max = to - from + 1; return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }
  then(resolve, reject) { return this.run().then(resolve, reject); }

  output() {
    // "*, products(name)" also reads the parent row through product_id.
    const parents = [...this.columns.matchAll(/(\w+)\((\w+)\)/g)].map(
      ([, parent, column]) =>
        `, ${text(parent)}, (select json_build_object(${text(column)}, p.${name(column)}) from ${name(parent)} p where p.id = t.${name(`${parent.replace(/s$/, '')}_id`)})`
    );
    const own = this.columns.replace(/,?\s*\w+\(\w+\)/g, '').trim();
    const row = own === '*' ? 'to_jsonb(t)' : `jsonb_build_object(${own.split(',').map((c) => `${text(c.trim())}, t.${name(c.trim())}`).join(',')})`;
    return parents.length ? `${row} || jsonb_build_object(${parents.join('').slice(1)})` : row;
  }

  sql() {
    const where = this.where.length ? ` where ${this.where.join(' and ')}` : '';
    if (this.op === 'select') {
      const sort = this.sorts.length ? ` order by ${this.sorts.join(', ')}` : '';
      return `select ${this.output()} as row from (select * from ${this.table}${where}${sort}${this.max === undefined ? '' : ` limit ${this.max}`} offset ${this.offset || 0}) t`;
    }
    const back = ` returning ${this.output()} as row`;
    if (this.op === 'delete') return `delete from ${this.table} t${where}${back}`;
    const rows = (Array.isArray(this.values) ? this.values : [this.values]).map((row) => JSON.parse(JSON.stringify(row)));
    const columns = [...new Set(rows.flatMap(Object.keys))].map(name);
    const source = `json_populate_recordset(null::${this.table}, ${text(rows)}::json)`;
    if (this.op === 'update') {
      return `update ${this.table} t set ${columns.map((c) => `${c} = s.${c}`).join(', ')} from (select ${columns} from ${source}) s${where.replace(/"(\w+)" (?=[=<>i])/g, 't."$1" ')}${back}`;
    }
    const conflict = this.onConflict
      ? ` on conflict (${this.onConflict.split(',').map(name)}) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`
      : '';
    return `insert into ${this.table} as t (${columns}) select ${columns} from ${source}${conflict}${back}`;
  }

  async run() {
    const pg = await ready;
    let rows;
    let count = null;
    try {
      rows = (await pg.query(this.sql())).rows.map(({ row }) => row);
      if (this.count) count = (await pg.query(`select count(*)::int as n from ${this.table}${this.where.length ? ` where ${this.where.join(' and ')}` : ''}`)).rows[0].n;
    } catch (error) {
      if (!error.code) throw error;
      return { data: null, error: { code: error.code, message: error.message }, count: null };
    }
    if (this.op !== 'select' && !this.returning) return { data: null, error: null };
    if (!this.mode) return { data: rows, error: null, count };
    if (rows.length === 1 || (this.mode === 'maybe' && !rows.length)) return { data: rows[0] || null, error: null };
    return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
  }
}
for (const operator of Object.keys(COMPARE)) {
  Query.prototype[operator] = function filter(column, value) {
    this.where.push(compare(column, operator, value));
    return this;
  };
}

const rpc = async (fn, args = {}) => {
  const pg = await ready;
  const named = Object.entries(args).map(([key, value]) => `${name(key)} => ${value === null ? 'null' : text(value)}`);
  try {
    const { rows: [row] } = await pg.query(`select to_jsonb(${name(fn)}(${named.join(', ')})) as result`);
    return { data: row.result, error: null };
  } catch (error) {
    return { data: null, error: { code: error.code, message: error.message, hint: error.hint } };
  }
};

const createClient = () => ({ ...fake.createClient(), from: (table) => new Query(table), rpc });

const seed = async (table, list) => {
  // Rows with different columns go in separately, so left-out columns get their default value.
  const groups = new Map();
  for (const row of [list].flat()) {
    const key = Object.keys(row).join();
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  const saved = [];
  for (const group of groups.values()) {
    const { data, error } = await new Query(table).insert(group).select();
    if (error) throw new Error(`Could not prepare ${table}: ${error.message}`);
    saved.push(...data);
  }
  return saved;
};
const rows = async (table) => (await new Query(table).select()).data;
const reset = async () => {
  fake.reset();
  const pg = await ready;
  const { rows: tables } = await pg.query("select tablename from pg_tables where schemaname = 'public'");
  // Emptying only what was filled keeps the tests fast.
  const { rows: filled } = await pg.query(
    tables.map(({ tablename }) => `select '${tablename}' as t where exists (select 1 from ${name(tablename)})`).join(' union all ')
  );
  // A refused row also uses up a number, so counters restart even for empty tables.
  const { rows: counters } = await pg.query("select sequencename from pg_sequences where schemaname = 'public' and last_value is not null");
  await pg.exec([
    ...(filled.length ? [`truncate ${filled.map(({ t }) => name(t)).join(', ')} cascade`] : []),
    ...counters.map(({ sequencename }) => `alter sequence ${name(sequencename)} restart`)
  ].join(';'));
  await seed('admins', { ...fake.owner, id: undefined });
};

module.exports = { ...fake, createClient, ready, reset, rows, seed };
