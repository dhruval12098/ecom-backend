// The welcome offer: a visitor joins the newsletter or makes an account and gets a personal discount code by email.
// What the code is worth is decided by the coupon the offer uses (couponRules.js).
const crypto = require('crypto');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { describeCoupon } = require('./couponRules');
const { EmailService } = require('./emailService');
const { MonitorService } = require('./monitorService');
const { fromDatabase, ShopError } = require('../utils/shopError');
const { readEmail, readText } = require('../utils/readText');
const { readNumber } = require('../utils/readNumber');
const { shopAddress } = require('../utils/shopAddress');

const MINUTE = 60 * 1000;
const MAX_ATTEMPTS = 5;
// Without letters and numbers that look alike.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const wrong = (message) => new ShopError(message, { status: 400, code: 'welcome' });
const makeEnding = () => Array.from({ length: 8 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
const check = ({ data, error }) => {
  if (error) throw fromDatabase(error);
  return data;
};
const from = (table) => createAdminClient().from(table);
const readOffer = async () => check(await from('welcome_offer').select('*').eq('id', 1).maybeSingle());
const readCoupon = async (id) => (id ? check(await from('coupons').select('*').eq('id', id).maybeSingle()) : null);

const isRunning = (coupon, now = new Date()) =>
  coupon?.status === 'active' && !(new Date(coupon.starts_at ?? 0) > now) &&
  !(coupon.expiry_date && new Date(coupon.expiry_date) <= now) && !(coupon.usage_limit && coupon.used_count >= coupon.usage_limit);

/** Also a coupon that starts later may be chosen. */
const canStillRun = (coupon) => isRunning({ ...coupon, starts_at: null });

class WelcomeService {
  /** For the pop-up in the shop. null: no offer now. */
  static async getPublicOffer() {
    const offer = await readOffer();
    if (!offer?.is_active) return null;
    const coupon = await readCoupon(offer.coupon_id);
    return isRunning(coupon) ? { title: offer.title, message: offer.message, ...describeCoupon(coupon) } : null;
  }

  static async getOffer() {
    const offer = (await readOffer()) ?? { id: 1, is_active: false, coupon_id: null, title: 'Welcome to Tulsi', message: null };
    const [coupon, totals] = await Promise.all([readCoupon(offer.coupon_id), createAdminClient().rpc('welcome_totals').then(check)]);
    // `shown`: the discount and the conditions, in the words of the shop, for the example in the admin.
    return { ...offer, is_running: Boolean(offer.is_active) && isRunning(coupon), shown: coupon && describeCoupon(coupon), totals };
  }

  /** Any coupon can be used. Each customer gets a personal copy of it, and the coupon itself keeps working as it did. */
  static async saveOffer({ is_active: isActive, coupon_id: couponId, title, message } = {}) {
    if (typeof isActive !== 'boolean') throw wrong('Choose if the pop-up is on or off');
    const id = readNumber(couponId, 'The code', { min: 1, max: Number.MAX_SAFE_INTEGER, isWhole: true, isOptional: true });
    const coupon = await readCoupon(id);
    if (id && !coupon) throw wrong('This code no longer exists. Choose another one.');
    if (isActive && !coupon) throw wrong('Choose a code before you switch the pop-up on');
    if (coupon && coupon.id !== (await readOffer())?.coupon_id && !canStillRun(coupon)) throw wrong('This coupon is switched off, expired or used up. Choose another one.');
    const row = { id: 1, is_active: isActive, coupon_id: id, title: readText(title, 'The title', 80), message: readText(message, 'The text', 300), updated_at: new Date().toISOString() };
    if (!row.title) throw wrong('Fill in a title');
    check(await from('welcome_offer').upsert(row));
    return WelcomeService.getOffer();
  }

  /**
   * Somebody left an email address. The answer never tells if the address was known already.
   * A code only goes to the address itself, so an address that does not exist gives nothing.
   */
  static async join({ email, source, wantsNews }) {
    const address = readEmail(email).toLowerCase();
    const own = check(await createAdminClient().rpc('join_welcome', { p_email: address, p_source: source, p_newsletter: wantsNews, p_ending: makeEnding() }));
    // A mail server that does not answer now must not lose the code: the scheduler tries again.
    if (own) await WelcomeService.sendCode(own).catch((error) => console.error('Welcome code not sent yet:', error.message));
  }

  static async leave(token) {
    if (UUID.test(String(token || ''))) check(await from('newsletter_subscribers').delete().eq('leave_token', token));
  }

  static async sendCode(own) {
    // Claimed first, so the scheduler and a visitor never send the same code twice.
    const claimed = check(await from('coupon_codes')
      .update({ send_attempts: own.send_attempts + 1, next_attempt_at: new Date(Date.now() + 10 * MINUTE * (own.send_attempts + 1)).toISOString() })
      .eq('id', own.id).eq('send_attempts', own.send_attempts).is('sent_at', null).select('id'));
    if (!claimed.length) return false;
    const [coupon, subscriber] = await Promise.all([
      readCoupon(own.coupon_id),
      from('newsletter_subscribers').select('leave_token').eq('email', own.email).maybeSingle().then(check)
    ]);
    try {
      const result = await EmailService.sendWelcomeCode({
        email: own.email, code: own.code, expiresAt: own.expires_at, offer: describeCoupon(coupon), shopUrl: shopAddress(),
        leaveUrl: subscriber && `${shopAddress()}/newsletter#${subscriber.leave_token}`
      });
      if (!result.sent) throw new Error(result.reason);
    } catch (error) {
      if (own.send_attempts + 1 >= MAX_ATTEMPTS) await MonitorService.reportProblem(`welcome code ${own.id}`, 'A welcome code could not be sent by email', error.message);
      throw error;
    }
    check(await from('coupon_codes').update({ sent_at: new Date().toISOString() }).eq('id', own.id));
    return true;
  }

  /** For the scheduler: codes that could not be sent the first time. */
  static async sendWaiting(limit = 10) {
    const waiting = check(await from('coupon_codes').select('*').is('sent_at', null).lt('send_attempts', MAX_ATTEMPTS)
      .lte('next_attempt_at', new Date().toISOString()).order('id', { ascending: true }).limit(limit));
    let failure;
    for (const own of waiting) await WelcomeService.sendCode(own).catch((error) => { failure = error; });
    if (failure) throw failure;
  }

  static async listPeople({ search, onlyNewsletter, page, pageSize }) {
    return check(await createAdminClient().rpc('welcome_people', {
      p_search: search || null, p_only_newsletter: onlyNewsletter, p_limit: pageSize, p_offset: (page - 1) * pageSize
    }));
  }

  static async removeSubscribers(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw wrong('Choose who to remove');
    const wanted = ids.map((id) => readNumber(id, 'A subscriber', { min: 1, max: Number.MAX_SAFE_INTEGER, isWhole: true }));
    return check(await from('newsletter_subscribers').delete().in('id', wanted).select('id')).length;
  }
}

module.exports = { WelcomeService };
