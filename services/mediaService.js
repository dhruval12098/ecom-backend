const { createAdminClient } = require('../supabase/config/supabaseClient');

const BUCKET = 'ecommerce';
const TRASH_FOLDER = 'trash';
const PAGE_SIZE = 1000;
const MOVES_AT_ONCE = 8;
const NO_SUCH_COLUMN = '42703';
const MISSING_TABLE_CODES = ['42P01', 'PGRST205'];

// Every table that can point to an image. If one cannot be read, nothing is deleted.
const TABLES_WITH_IMAGES = [
  'hero_slides', 'trends', 'products', 'deleted_products', 'product_images', 'product_variants', 'product_reviews',
  'categories', 'subcategories', 'special_categories', 'special_subcategories', 'special_products',
  'special_category_labels', 'founders', 'leadership_team', 'about_us_story', 'homepage_sections',
  'announcement_bar', 'docs_pages', 'contact_info', 'store_settings'
];

const bucket = () => createAdminClient().storage.from(BUCKET);

const collectText = (value, out) => {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectText(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => collectText(item, out));
  return out;
};

const readAllRows = async (table) => {
  const client = createAdminClient();
  const rows = [];
  let sorted = true;
  // Step by what arrived, because the server may return fewer rows than asked for.
  for (;;) {
    const from = rows.length;
    const query = client.from(table).select('*');
    const { data, error } = await (sorted ? query.order('id', { ascending: true }) : query)
      .range(from, from + PAGE_SIZE - 1);
    if (error?.code === NO_SUCH_COLUMN && sorted) {
      sorted = false;
      continue;
    }
    if (error) {
      if (MISSING_TABLE_CODES.includes(error.code)) return [];
      throw new Error(`Could not check "${table}", so no image was deleted: ${error.message}`);
    }
    if (!data?.length) return rows;
    rows.push(...data);
  }
};

const forEachLimited = async (items, worker) => {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(MOVES_AT_ONCE, queue.length) }, async () => {
      while (queue.length) await worker(queue.shift());
    })
  );
};

// The bin entry's name carries when, who and the original path, so no extra table is needed.
// Supabase storage refuses some characters, such as "~", so the parts are joined with dots.
const toTrashName = (path, adminId, now) =>
  `${now}.${String(adminId).replace(/[^\w-]/g, '')}.${Buffer.from(path).toString('base64url')}`;

const fromTrashName = (name) => {
  const [time, adminId, encoded] = String(name).split('.');
  if (!/^\d{13}$/.test(time) || !/^[\w-]+$/.test(encoded || '')) return null;
  const path = Buffer.from(encoded, 'base64url').toString();
  if (!path || path.includes('..') || path.startsWith(`${TRASH_FOLDER}/`)) return null;
  return { name, originalPath: path, deletedAt: new Date(Number(time)).toISOString(), deletedBy: adminId };
};

class MediaService {
  static async listFiles(folder) {
    const files = [];
    for (let offset = 0; ; ) {
      const { data, error } = await bucket().list(folder, {
        limit: PAGE_SIZE,
        offset,
        sortBy: { column: 'created_at', order: 'desc' }
      });
      if (error) throw new Error(`Storage list error: ${error.message}`);
      if (!data?.length) return files;
      // Folders come back without an id.
      files.push(...data.filter((file) => file.id));
      offset += data.length;
    }
  }

  static async findUsedPaths(paths) {
    const used = new Set();
    // All tables are read at the same time. If any read fails, the whole check fails.
    const tables = await Promise.all(TABLES_WITH_IMAGES.map(readAllRows));
    for (const rows of tables) {
      const texts = collectText(rows, []).filter((text) => text.includes('/'));
      for (const path of paths) {
        // Match on the path, not the whole address, so images saved under an older address still count.
        const variants = [path, encodeURI(path), path.split('/').map(encodeURIComponent).join('/')];
        if (texts.some((text) => variants.some((variant) => text.includes(variant)))) used.add(path);
      }
    }
    return [...used];
  }

  static async moveToTrash(paths, adminId) {
    const now = Date.now();
    const moved = [];
    const failed = [];
    await forEachLimited(paths, async (path) => {
      const { error } = await bucket().move(path, `${TRASH_FOLDER}/${toTrashName(path, adminId, now)}`);
      if (error) failed.push({ path, error: error.message });
      else moved.push(path);
    });
    console.log(`[media] admin ${adminId} moved ${moved.length} image(s) to the bin, ${failed.length} failed`);
    return { moved, failed };
  }

  static async listTrash() {
    const files = await MediaService.listFiles(TRASH_FOLDER);
    return files
      .map((file) => fromTrashName(file.name))
      .filter(Boolean)
      .map((entry) => ({
        ...entry,
        publicUrl: bucket().getPublicUrl(`${TRASH_FOLDER}/${entry.name}`).data.publicUrl
      }))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  static async restore(names, adminId) {
    const restored = [];
    const failed = [];
    await forEachLimited(names, async (name) => {
      const entry = fromTrashName(name);
      if (!entry) {
        failed.push({ name, error: 'Not a recycle bin image' });
        return;
      }
      const { error } = await bucket().move(`${TRASH_FOLDER}/${entry.name}`, entry.originalPath);
      if (error) failed.push({ name, error: error.message });
      else restored.push(entry.originalPath);
    });
    console.log(`[media] admin ${adminId} restored ${restored.length} image(s), ${failed.length} failed`);
    return { restored, failed };
  }
}

module.exports = { MediaService };
