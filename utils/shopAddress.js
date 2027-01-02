/** The address of the shop, for links in the admin and in emails. */
const shopAddress = () => new URL(process.env.WORLDLINE_RETURN_URL || 'http://localhost:3000').origin;

module.exports = { shopAddress };
