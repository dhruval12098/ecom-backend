const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const { adminToken, api, db, start, stop } = require('./helpers/testApp');

const token = adminToken;
const address = (path) => `https://store.test/storage/v1/object/public/ecommerce/${path}`;
const remove = (paths) => api('DELETE', '/api/storage', { token, body: { paths } });

before(start);
after(stop);
beforeEach(() => {
  db.reset();
  db.control.failNext = null;
});

const addFiles = (folder, count) => {
  const paths = Array.from({ length: count }, (_, i) => `${folder}/image ${i}.jpg`);
  paths.forEach((path) => db.files.set(path, '2026-01-01T00:00:00Z'));
  return paths;
};

test('deleting 98 images puts them in the bin, and all 98 can be restored', async () => {
  const paths = addFiles('products/main', 98);
  assert.equal((await remove(paths)).json.data.moved.length, 98);
  assert.ok(paths.every((path) => !db.files.has(path)));

  const bin = await api('GET', '/api/storage/trash', { token });
  assert.equal(bin.json.data.length, 98);
  assert.equal(bin.json.data[0].deletedBy, '1');

  const names = bin.json.data.map((image) => image.name);
  const restored = await api('POST', '/api/storage/restore', { token, body: { names } });
  assert.equal(restored.json.data.restored.length, 98);
  assert.deepEqual([...db.files.keys()].sort(), [...paths].sort());
});

test('an image in use is never deleted, wherever it is used', async () => {
  const [path, other] = addFiles('hero-folder', 2);
  const places = {
    products: { image_url: address(path) },
    product_images: { image_url: encodeURI(address(path)) },
    about_us_story: { image_url: address(path) },
    leadership_team: { image_url: address(path) },
    store_settings: { logo_url: address(path) },
    homepage_sections: { data: { items: [{ image: address(path) }] } },
    trends: { image_url: `https://old-project.test/storage/v1/object/public/ecommerce/${path}` }
  };
  for (const [table, row] of Object.entries(places)) {
    db.seed(table, [row]);
    const { status, json } = await remove([path, other]);
    assert.equal(status, 409, table);
    assert.deepEqual(json.data.referencedPaths, [path], table);
    assert.ok(db.files.has(other), table);
    db.table(table).length = 0;
  }
});

test('an image used after the first 1000 rows is still protected', async () => {
  const [path] = addFiles('products/gallery', 1);
  db.seed('product_images', Array.from({ length: 1200 }, (_, i) => ({ image_url: address(`x/${i}.jpg`) })));
  db.seed('product_images', [{ image_url: address(path) }]);
  assert.equal((await remove([path])).status, 409);
});

test('if the database cannot be checked, nothing is deleted', async () => {
  const paths = addFiles('categories', 3);
  db.control.failNext = (query) => query.name === 'trends';
  const { status } = await remove(paths);
  assert.equal(status, 500);
  assert.ok(paths.every((path) => db.files.has(path)));
});

test('unsafe paths and bin names are refused', async () => {
  assert.equal((await remove(['../secret', 'trash/a.jpg', 'other/a.jpg', 5])).status, 400);
  addFiles('trends', 1);
  const bad = await api('POST', '/api/storage/restore', { token, body: { names: ['trends/image 0.jpg', 'x~y~z'] } });
  assert.equal(bad.status, 502);
  assert.equal(bad.json.data.failed.length, 2);
});

test('the image list is complete, not cut at 100', async () => {
  addFiles('trends', 230);
  assert.equal((await api('GET', '/api/storage/images?prefix=trends', { token })).json.data.length, 230);
});

test('saving a gallery keeps, adds, reorders and removes the right images', async () => {
  db.seed('product_images', ['a', 'b', 'c'].map((name, i) => ({ product_id: 1, image_url: name, sort_order: i })));
  const { json } = await api('PUT', '/api/products/1/images', { token, body: { images: ['c', 'new', 'a'] } });
  assert.deepEqual(json.data.map((row) => row.image_url), ['c', 'new', 'a']);
  assert.equal(db.table('product_images').find((row) => row.image_url === 'a').id, 1);
});

test('a failed gallery save does not empty the gallery', async () => {
  db.seed('product_images', [{ product_id: 1, image_url: 'a', sort_order: 0 }]);
  db.control.failNext = (query) => query.op === 'insert' && query.name === 'product_images';
  assert.equal((await api('PUT', '/api/products/1/images', { token, body: { images: ['b'] } })).status, 400);
  assert.deepEqual(db.table('product_images').map((row) => row.image_url), ['a']);
  assert.equal((await api('PUT', '/api/products/1/images', { token, body: {} })).status, 400);
  assert.equal(db.table('product_images').length, 1);
});
