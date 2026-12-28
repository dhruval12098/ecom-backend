const crypto = require('crypto');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { ShopError } = require('../utils/shopError');

const HOUR = 60 * 60 * 1000;
const OPEN_WITHIN = HOUR;
const LASTS = 7 * 24 * HOUR;
const CODE = /^[\w-]{43}$/;

const createCode = () => crypto.randomBytes(32).toString('base64url');
const hash = (code) => crypto.createHash('sha256').update(code).digest('hex');
const now = () => new Date().toISOString();
const later = (time) => new Date(Date.now() + time).toISOString();
const table = () => createAdminClient().from('preview_links');
const read = async (query) => {
  const { data, error } = await query;
  if (error) throw new Error(`Database error: ${error.message}`);
  return data;
};
const shopAddress = () => new URL(process.env.WORLDLINE_RETURN_URL || 'http://localhost:3000').origin;

/** Lets the owner look at the shop while it is closed for everyone else. */
class PreviewLinksService {
  static async create(adminId) {
    const admin = await read(createAdminClient().from('admins').select('id, session_version').eq('id', adminId).maybeSingle());
    if (!admin) throw new ShopError('Log in with your own login to make a private link', { status: 400, code: 'preview' });
    await read(table().delete().lte('ends_at', now()));
    const code = createCode();
    await read(table().insert({ admin_id: admin.id, admin_version: admin.session_version, code_hash: hash(code), ends_at: later(OPEN_WITHIN) }));
    // Behind the # the code is not sent to any server, so it stays out of logs and message previews.
    return { link: `${shopAddress()}/preview#${code}` };
  }

  /** Works once: the code of the link is replaced by a new one that only this browser gets. */
  static async open(code) {
    const pass = createCode();
    const opened = CODE.test(code)
      ? await read(
        table().update({ code_hash: hash(pass), opened_at: now(), ends_at: later(LASTS) })
          .eq('code_hash', hash(code)).is('opened_at', null).gt('ends_at', now()).select('id, admin_id, admin_version')
      )
      : [];
    if (!opened.length || !(await PreviewLinksService.isOwner(opened[0]))) {
      throw new ShopError('This link was already used or is too old. Make a new one in the admin.', { status: 404, code: 'preview' });
    }
    return { pass, seconds: LASTS / 1000 };
  }

  static async isValid(pass) {
    if (!CODE.test(pass)) return false;
    const row = await read(table().select('admin_id, admin_version, opened_at').eq('code_hash', hash(pass)).gt('ends_at', now()).maybeSingle());
    return Boolean(row?.opened_at) && PreviewLinksService.isOwner(row);
  }

  static async isOwner({ admin_id: id, admin_version: version }) {
    const admin = await read(createAdminClient().from('admins').select('role, session_version').eq('id', id).maybeSingle());
    return admin?.role === 'owner' && admin.session_version === version;
  }

  static async closeAll() {
    await read(table().delete().gt('id', 0));
  }
}

module.exports = { PreviewLinksService };
