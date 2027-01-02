const { createAdminClient } = require('../supabase/config/supabaseClient');
const { escapeLike } = require('../utils/escapeLike');

const { readNumber } = require('../utils/readNumber');
const { ShopError } = require('../utils/shopError');

const wrong = (message) => new ShopError(message, { status: 400, code: 'coupon' });
const COLUMNS = 'id, code, discount_type, discount_value, expiry_date, usage_limit, used_count, status';
const RULES = 'min_subtotal, for_products, for_meals, for_deals, category_ids, starts_at, first_order_only, uses_per_email, is_personal, valid_days';

const readSwitch = (value, label) => {
  if (value !== undefined && typeof value !== 'boolean') throw wrong(`${label} must be on or off`);
  return value;
};
const readDate = (value, label) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (Number.isNaN(Date.parse(value))) throw wrong(`${label} is not a valid date`);
  return value;
};
const readCategories = (value) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Array.isArray(value) || !value.length) throw wrong('Choose at least one category, or choose all categories');
  return [...new Set(value.map((id) => readNumber(id, 'A category', { min: 1, max: Number.MAX_SAFE_INTEGER, isWhole: true })))];
};
/** An optional number: undefined is "not changed", empty is "no limit". */
const readLimit = (value, label, rule) => (value === undefined ? undefined : readNumber(value, label, { ...rule, isOptional: true }));

/** The fields of a coupon. A rule that is not sent is not changed; for a new coupon it is off. */
const readCoupon = (payload) => {
  if (!payload.code || !payload.discountType || payload.discountValue === undefined) throw wrong('Code, discount type and discount value are required');
  const code = String(payload.code).trim();
  if (!code || code.length > 40) throw wrong('The code can have at most 40 characters');
  const row = {
    code,
    discount_type: payload.discountType,
    discount_value: readNumber(payload.discountValue, 'The discount', { above: 0, max: payload.discountType === 'percentage' ? 100 : 10_000 }),
    usage_limit: readNumber(payload.usageLimit, 'The number of uses', { min: 1, max: 1_000_000, isWhole: true, isOptional: true }),
    status: payload.status || 'active',
    expiry_date: readDate(payload.expiryDate, 'The end date'),
    starts_at: readDate(payload.startsAt, 'The start date'),
    min_subtotal: readLimit(payload.minSubtotal, 'The minimum order', { above: 0, max: 100_000 }),
    uses_per_email: readLimit(payload.usesPerEmail, 'The uses per customer', { min: 1, max: 1000, isWhole: true }),
    valid_days: readLimit(payload.validDays, 'The number of days', { min: 1, max: 3650, isWhole: true }),
    for_products: readSwitch(payload.forProducts, 'Normal products'),
    for_meals: readSwitch(payload.forMeals, 'Meals'),
    for_deals: readSwitch(payload.forDeals, 'Tulsi Deals'),
    first_order_only: readSwitch(payload.firstOrderOnly, 'First order only'),
    is_personal: readSwitch(payload.isPersonal, 'Personal codes'),
    category_ids: readCategories(payload.categoryIds)
  };
  return Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
};

/** Checks that the rules make sense together, as they will be after saving. */
const checkTogether = (row) => {
  if (row.for_products === false && row.for_meals === false) throw wrong('Choose what the code is for: normal products, meals or both');
  if (row.valid_days && !row.is_personal) throw wrong('Only personal codes can be valid for a number of days');
  if (!row.expiry_date && !(row.is_personal && row.valid_days)) throw wrong('Code, discount type, discount value, and expiry date are required');
  if (row.starts_at && row.expiry_date && new Date(row.starts_at) >= new Date(row.expiry_date)) throw wrong('The end date must be after the start date');
};
const notSaved = (error) => {
  if (error.message?.includes('welcome_offer')) return wrong('The welcome offer uses this code. Choose another code there first.');
  return new Error(`Database error: ${error.message}`);
};

class CouponsService {
  static async getAllCoupons() {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('coupons')
      .select('*')
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data || [];
  }

  /** A code that a shopper typed: a normal one, or the personal copy that one person received by email. */
  static async findByCode(value) {
    const code = String(value || '').trim();
    if (!code || code.length > 64) return null;
    const db = createAdminClient();
    const read = async (query) => {
      const { data, error } = await query.limit(1).maybeSingle();
      if (error) throw new Error(`Database error: ${error.message}`);
      return data || null;
    };
    const coupons = () => db.from('coupons').select(`${COLUMNS}, ${RULES}`);
    // Escape LIKE wildcards, otherwise "%" would match any coupon.
    const coupon = await read(coupons().ilike('code', escapeLike(code)));
    if (coupon) return coupon;
    const own = await read(db.from('coupon_codes').select('coupon_id, code, expires_at').eq('code', code.toUpperCase()));
    const rules = own && await read(coupons().eq('id', own.coupon_id));
    return rules && { ...rules, code: own.code, expiry_date: own.expires_at };
  }

  /** What anyone may see of a code. */
  static async describeCode(value) {
    const coupon = await CouponsService.findByCode(value);
    return coupon && Object.fromEntries(COLUMNS.split(', ').map((name) => [name, coupon[name]]));
  }

  /** Why this person cannot use it, or null. Without an email address this is checked when the order is placed. */
  static async personProblem(coupon, email, customerId = null) {
    if (!email || !(coupon.is_personal || coupon.first_order_only || coupon.uses_per_email)) return null;
    const { data, error } = await createAdminClient().rpc('coupon_person_problem', {
      p_coupon_id: coupon.id, p_code: coupon.code, p_email: email, p_customer_id: customerId
    });
    if (error) throw new Error(`Database error: ${error.message}`);
    return data || null;
  }

  static async getCouponById(id) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('coupons')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Coupon not found');
    }

    return data;
  }

  static async createCoupon(payload = {}) {
    const row = readCoupon(payload);
    checkTogether(row);
    const { data, error } = await createAdminClient().from('coupons')
      .insert({ ...row, used_count: payload.usedCount ?? 0 }).select().single();
    if (error) throw notSaved(error);
    return data;
  }

  static async updateCoupon(id, payload = {}) {
    const row = readCoupon(payload);
    const existing = await CouponsService.getCouponById(id);
    checkTogether({ ...existing, ...row });
    if (row.is_personal === false && existing.is_personal) await CouponsService.checkNotWelcome(id);
    const { data, error } = await createAdminClient().from('coupons')
      .update({ ...row, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw notSaved(error);
    if (!data) throw new Error('Coupon not found');
    return data;
  }

  /** The pop-up can only give out personal codes. */
  static async checkNotWelcome(id) {
    const { data, error } = await createAdminClient().from('welcome_offer').select('id').eq('coupon_id', id).maybeSingle();
    if (error) throw new Error(`Database error: ${error.message}`);
    if (data) throw wrong('The welcome offer uses this code, so it must stay personal. Choose another code there first.');
  }

  static async deleteCoupon(id) {
    const { error } = await createAdminClient().from('coupons').delete().eq('id', id);
    if (error) throw notSaved(error);
  }
}

module.exports = { CouponsService };
