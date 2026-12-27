// Sends every admin form to the real backend, on a real Postgres with the live table rules.
process.env.TEST_DB = 'postgres';
const assert = require('node:assert/strict');
const { after, before, beforeEach, describe, test } = require('node:test');
const { adminToken: token, api, db, start, stop } = require('./helpers/testApp');
const { forms, parents } = require('./helpers/forms');

before(async () => {
  await db.ready;
  await start();
});
after(stop);

const values = (fields) => Object.fromEntries(Object.entries(fields).map(([key, [, value]]) => [key, value]));

for (const form of forms) {
  describe(form.name, () => {
    const fields = { ...form.required, ...form.optional };
    const everything = values(fields);
    const post = (body) => api('POST', form.url, { token, body });
    const saved = () => db.rows(form.table);
    let already;

    beforeEach(async () => {
      await db.reset();
      for (const parent of form.parents || []) await db.seed(...parents[parent]);
      already = (await saved()).length;
    });

    const assertRefused = async ({ status, text }) => {
      assert.ok(status >= 400, `was accepted with ${status}`);
      assert.equal((await saved()).length, already, `something was saved: ${text.slice(0, 200)}`);
    };
    const newest = async () => (await saved()).at(-1);

    test('saves every field in the right place', async () => {
      const { status, text } = await post(everything);
      assert.ok(status < 300, text);
      const row = await newest();
      for (const [key, [column, value]] of Object.entries(fields)) assert.deepEqual(row[column], value, key);
    });

    test('can be saved with only the required fields', async () => {
      const { status, text } = await post(values(form.required));
      assert.ok(status < 300, text);
      assert.equal((await saved()).length, already + 1);
    });

    for (const key of Object.keys(form.required)) {
      for (const [label, value] of [['missing', undefined], ['empty', null]]) {
        test(`${key} ${label}: refused, nothing saved`, async () => assertRefused(await post({ ...everything, [key]: value })));
      }
    }
    for (const key of Object.keys(form.optional)) {
      test(`${key} may be empty`, async () => {
        const { status, text } = await post({ ...everything, [key]: null });
        assert.ok(status < 300, text);
      });
    }
    for (const key of form.notNumbers || []) {
      test(`${key} with letters instead of a number: refused`, async () => assertRefused(await post({ ...everything, [key]: 'abc' })));
    }
    for (const [key, value] of Object.entries(form.invalid || {})) {
      test(`${key} "${value}": refused`, async () => assertRefused(await post({ ...everything, [key]: value })));
    }

    test('an edit changes the record and does not add another', async () => {
      await post(everything);
      const { id } = await newest();
      const url = form.updateUrl ? form.updateUrl(id) : `${form.url}/${id}`;
      const { status, text } = await api('PUT', url, { token, body: everything });
      assert.ok(status < 300, text);
      assert.equal((await saved()).length, already + 1);
      const row = (await saved()).find((item) => item.id === id);
      for (const [key, [column, value]] of Object.entries(fields)) assert.deepEqual(row[column], value, key);
    });

    test('a visitor without a login cannot save it', async () => assertRefused(await api('POST', form.url, { body: everything })));
  });
}
