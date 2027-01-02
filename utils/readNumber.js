const { ShopError } = require('./shopError');

const isEmpty = (value) => value === undefined || value === null || value === '';

/** A number from a form, or a clear message about what is wrong. An optional field that is empty gives null. */
const readNumber = (value, label, { min = 0, max = 1_000_000, above, isWhole = false, isOptional = false } = {}) => {
  if (isEmpty(value) && isOptional) return null;
  const number = typeof value === 'boolean' || isEmpty(value) ? NaN : Number(value);
  const problem =
    (!Number.isFinite(number) && 'must be a number') ||
    (isWhole && !Number.isInteger(number) && 'must be a whole number') ||
    (above !== undefined && number <= above && `must be more than ${above}`) ||
    (number < min && `cannot be lower than ${min}`) ||
    (number > max && `cannot be higher than ${max}`);
  if (problem) throw new ShopError(`${label} ${problem}`, { status: 400, code: 'number' });
  return number;
};

module.exports = { readNumber };
