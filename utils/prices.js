const isEmpty = (value) => value === undefined || value === null || value === '';
const isNumber = (value) => !isEmpty(value) && Number.isFinite(Number(value));
// The small addition keeps 1.005 from being stored as 1.00499… and rounded down.
const toCents = (amount) => Math.round(Number(amount || 0) * 100 + 1e-7);
const toAmount = (cents) => cents / 100;

/**
 * What a product, a size or a meal costs now. `normalCents` is the higher price it had before, or null.
 * With a higher price before it is a deal: this one rule decides the Tulsi Deals page and the discount codes.
 */
const priceNow = ({ price, original_price: oldPrice }, plan) => {
  const unitCents = toCents(plan?.scheduled_price ?? price);
  const normalCents = toCents(plan?.normal_price ?? oldPrice);
  return { unitCents, normalCents: normalCents > unitCents ? normalCents : null };
};

module.exports = { isEmpty, isNumber, priceNow, toAmount, toCents };
