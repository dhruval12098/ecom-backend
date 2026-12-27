// Every database field must match the agreed list in schema-contract.json.
const assert = require('node:assert/strict');
const { before, describe, test } = require('node:test');
const contract = require('./schema-contract.json');
const { openDatabase } = require('./helpers/postgres');
const { readContract } = require('./helpers/schemaContract');

let pg;
let actual;
before(async () => {
  pg = await openDatabase();
  actual = await readContract(pg);
});

describe('fields', () => {
  for (const [name, rule] of Object.entries(contract.fields)) {
    test(`${name} is ${rule}`, () => assert.equal(actual.fields[name], rule));
  }
});

describe('rules', () => {
  for (const [name, rule] of Object.entries(contract.rules)) {
    test(`${name}`, () => assert.equal(actual.rules[name], rule));
  }
});

test('no field or rule was added without agreeing to it', () => {
  assert.deepEqual(Object.keys(actual.fields).sort(), Object.keys(contract.fields).sort());
  assert.deepEqual(Object.keys(actual.rules).sort(), Object.keys(contract.rules).sort());
});

test('no table is open to the public browser key', async () => {
  const { rows } = await pg.query(`
    select c.relname, c.relrowsecurity as locked,
      has_table_privilege('anon', c.oid, 'select, insert, update, delete')
        or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete') as reachable
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'`);
  assert.ok(rows.length >= 38);
  assert.deepEqual(rows.filter((row) => !row.locked || row.reachable), []);
});
