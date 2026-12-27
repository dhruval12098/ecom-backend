// Remembers what goes wrong and what admins do, so nothing important happens unseen.
const { createAdminClient } = require('../supabase/config/supabaseClient');

const HOUR = 60 * 60 * 1000;
const MAIL_AGAIN_AFTER = 12 * HOUR;
const KEEP_PROBLEMS = 30 * 24 * HOUR;
const KEEP_ACTIVITY = 365 * 24 * HOUR;
const cut = (value, length = 500) => String(value ?? '').slice(0, length);
const ago = (time) => new Date(Date.now() - time).toISOString();

const check = ({ data, error }) => {
  if (error) throw new Error(`Database error: ${error.message}`);
  return data;
};

class MonitorService {
  // Reporting must never cause a second failure, so this only writes to the server log when it cannot save.
  static async reportProblem(key, title, details) {
    console.error(`${title}:`, details);
    try {
      check(await createAdminClient().rpc('report_problem', { p_key: cut(key, 200), p_title: cut(title, 200), p_details: cut(details) }));
    } catch (error) {
      console.error('Could not save a problem:', error.message);
    }
  }

  static async logActivity(admin, action, subject, details) {
    try {
      check(await createAdminClient().from('admin_activity').insert({
        admin_id: admin.id, admin_email: admin.email, action, subject: cut(subject, 200), details: details ? cut(details) : null
      }));
    } catch (error) {
      console.error('Could not save an activity:', error.message);
    }
  }

  static async listActivity({ limit = 50, offset = 0 } = {}) {
    return check(await createAdminClient().from('admin_activity').select('*')
      .order('id', { ascending: false }).range(offset, offset + limit - 1));
  }

  static async listProblems() {
    return check(await createAdminClient().from('problems').select('*').order('last_at', { ascending: false }).limit(50));
  }

  static async closeProblem(key) {
    check(await createAdminClient().from('problems').delete().eq('key', key));
  }

  // Mails new problems in one message. A problem that keeps happening is mailed again after 12 hours.
  static async mailProblems(sendMail) {
    const all = check(await createAdminClient().from('problems').select('*').order('last_at', { ascending: false }).limit(50));
    const news = all.filter(({ mailed_at: mailed, last_at: last }) =>
      !mailed || (new Date(last) > new Date(mailed) && Date.now() - new Date(mailed) > MAIL_AGAIN_AFTER));
    if (!news.length) return 0;
    const result = await sendMail(news);
    if (!result?.sent) return 0;
    check(await createAdminClient().from('problems').update({ mailed_at: new Date().toISOString() }).in('key', news.map(({ key }) => key)));
    return news.length;
  }

  static async cleanUp() {
    const db = createAdminClient();
    check(await db.from('problems').delete().lte('last_at', ago(KEEP_PROBLEMS)));
    check(await db.from('admin_activity').delete().lte('created_at', ago(KEEP_ACTIVITY)));
  }
}

module.exports = { MonitorService };
