/** The number in an address such as /products/12. Anything else ("12abc", "1 or 1=1") gives NaN, so it can never reach the wrong row. */
const readId = (value) => (/^\d{1,15}$/.test(String(value)) ? Number(value) : NaN);

module.exports = { readId };
