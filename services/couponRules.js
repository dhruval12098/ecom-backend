// What a discount code is for, and how much it gives. Every code follows these same rules.
// Rules about the person (first order, uses per email address) are in the database function coupon_person_problem.
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { toAmount, toCents } = require('../utils/prices');

const euro = (cents) => `€${toAmount(cents).toFixed(2)}`;
const isOff = (value) => value === false;

/** Why this line gets no discount, or null. */
const whyNot = (coupon, line) => {
  const isMeal = line.type === 'special';
  if (isMeal ? isOff(coupon.for_meals) : isOff(coupon.for_products)) return isMeal ? 'meals' : 'products';
  if (isOff(coupon.for_deals) && line.normalCents) return 'deals';
  if (!isMeal && coupon.category_ids && !coupon.category_ids.map(Number).includes(line.categoryId)) return 'categories';
  return null;
};

const categoryNames = async (ids) => {
  const { data, error } = await createAdminClient().from('categories').select('name').in('id', ids);
  if (error) throw new Error(`Database error: ${error.message}`);
  return data.map(({ name }) => name).join(', ');
};

const explain = async (coupon, reason) => ({
  meals: () => 'Meals are not included in this code.',
  products: () => 'This code is only for meals.',
  deals: () => 'Tulsi Deals products are not included in this code.',
  categories: async () => `This code is only for: ${await categoryNames(coupon.category_ids)}.`
})[reason]();

/**
 * Marks the lines that get a discount (`counts`) and gives the discount in cents.
 * `note`: what the shopper should know. `problem`: why the code does nothing for this cart.
 */
const applyCoupon = async (coupon, lines) => {
  const reasons = lines.map((line) => whyNot(coupon, line));
  lines.forEach((line, index) => { line.counts = !reasons[index]; });
  const eligible = lines.reduce((sum, line) => sum + (line.counts ? line.totalCents : 0), 0);
  const notes = await Promise.all([...new Set(reasons.filter(Boolean))].map((reason) => explain(coupon, reason)));
  const note = notes.join(' ') || null;
  const nothing = (problem) => ({ discount: 0, note: null, problem });

  if (lines.length && !eligible) return nothing(note);
  const minimum = toCents(coupon.min_subtotal);
  if (lines.length && eligible < minimum) {
    return nothing([`This code works from ${euro(minimum)}. Add ${euro(minimum - eligible)} more to use it.`, note].filter(Boolean).join(' '));
  }
  const value = Number(coupon.discount_value || 0);
  const cents = String(coupon.discount_type).toLowerCase() === 'fixed' ? toCents(value) : Math.round((eligible * value) / 100 + 1e-7);
  return { discount: Math.max(0, Math.min(eligible, cents)), eligible, note, problem: null };
};

/** The rules in words, for the pop-up and the email. */
const describeCoupon = (coupon) => {
  const value = Number(coupon.discount_value);
  const conditions = [
    coupon.min_subtotal && `For orders from ${euro(toCents(coupon.min_subtotal))}`,
    coupon.valid_days && `Valid for ${coupon.valid_days} day${coupon.valid_days === 1 ? '' : 's'}`,
    coupon.expiry_date && !coupon.valid_days && `Valid until ${new Date(coupon.expiry_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' })}`,
    isOff(coupon.for_products) && 'For meals only',
    isOff(coupon.for_meals) && 'Not for meals',
    isOff(coupon.for_deals) && 'Not for Tulsi Deals products',
    coupon.category_ids && 'For selected categories',
    'Cannot be combined with other codes'
  ].filter(Boolean);
  return {
    discount: coupon.discount_type === 'fixed' ? euro(toCents(value)) : `${value}%`,
    is_first_order: Boolean(coupon.first_order_only),
    conditions
  };
};

module.exports = { applyCoupon, describeCoupon };
