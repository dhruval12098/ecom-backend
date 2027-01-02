// Who may call each route. A route that is not listed here is for admins only.
//
//   public   - anyone
//   customer - a logged-in customer, limited to their own records
//   order    - the owner of one order, or a guest holding a token for it
//   cron     - the scheduler key, or an admin
//   owner    - an admin with the owner role; staff are refused
const ID = '\\d+';
const SLUG = '[^/]+';

const RULES = [
  ['GET', '/api/health', 'public'],

  // Catalogue and content shown in the shop
  ['GET', '/api/hero-slides(/meta)?', 'public'],
  ['GET', '/api/trends(/meta)?', 'public'],
  ['GET', '/api/categories(/meta)?', 'public'],
  ['GET', '/api/subcategories', 'public'],
  ['GET', '/api/special-categories', 'public'],
  ['GET', '/api/special-subcategories', 'public'],
  ['GET', '/api/special-category-labels', 'public'],
  ['GET', `/api/special-products(/${ID})?`, 'public'],
  ['GET', `/api/products/slug/${SLUG}`, 'public'],
  ['GET', `/api/products/${ID}(/variants)?`, 'public'],
  ['GET', '/api/menu', 'public'],
  ['GET', '/api/deals', 'public'],
  ['GET', '/api/scheduled-pricing/active(-all)?', 'public'],
  ['GET', '/api/product-reviews(/public)?', 'public'],
  ['GET', '/api/homepage-sections', 'public'],
  ['GET', '/api/homepage-section-defs', 'public'],
  ['GET', '/api/announcement-bar(/meta)?', 'public'],
  ['GET', '/api/about-story', 'public'],
  ['GET', '/api/founders', 'public'],
  ['GET', '/api/leadership', 'public'],
  ['GET', '/api/contact/info', 'public'],
  ['GET', '/api/faqs', 'public'],
  ['GET', `/api/docs(/${SLUG})?`, 'public'],
  ['GET', '/api/shipping-rates', 'public'],
  ['GET', '/api/delivery-zones', 'public'],
  ['GET', '/api/settings', 'public'],

  // Actions a visitor may take
  ['POST', '/api/delivery-zones/validate', 'public'],
  ['POST', '/api/coupons/validate', 'public'],
  ['POST', '/api/contact/messages', 'public'],
  ['POST', '/api/newsletter(/leave)?', 'public'],
  ['POST', '/api/support/tickets', 'public'],
  ['POST', '/api/guest-orders/(request-otp|verify)', 'public'],
  ['POST', '/api/orders(/quote)?', 'public'],
  ['POST', '/api/admin-auth/login', 'public'],

  // The shop asks this while it is closed. The secret code in the request is the proof.
  ['POST', '/api/preview-links/open', 'public'],
  ['GET', '/api/preview-links/check', 'public'],

  // Worldline calls this. The route checks the signature itself.
  ['(GET|POST)', '/api/worldline/webhook', 'public'],

  // One order
  ['GET', `/api/orders/${ID}(/invoice)?`, 'order'],
  ['POST', '/api/worldline/hosted-checkout', 'order'],
  ['GET', '/api/worldline/checkout-status', 'order'],
  ['POST', '/api/product-reviews', 'order'],

  // The customer's own account
  ['GET', '/api/orders', 'customer'],
  ['GET', '/api/customers/profile', 'customer'],
  ['POST', '/api/customers', 'customer'],
  ['GET', '/api/customers/me/data', 'customer'],
  ['DELETE', '/api/customers/me', 'customer'],
  ['(GET|POST)', '/api/customer-addresses', 'customer'],
  ['(PUT|DELETE)', `/api/customer-addresses/${ID}`, 'customer'],
  ['POST', `/api/customer-addresses/${ID}/default`, 'customer'],
  ['POST', `/api/support/tickets/${SLUG}/messages`, 'customer'],

  ['(GET|POST)', '/api/orders/email-queue/process', 'cron'],

  // Money, shop settings and logins
  ['POST', '/api/worldline/refund', 'owner'],
  ['POST', `/api/orders/${ID}/archive`, 'owner'],
  ['(POST|PUT|DELETE)', `/api/vat-rates(/${ID})?`, 'owner'],
  ['PUT', '/api/settings', 'owner'],
  ['POST', '/api/settings/test-smtp', 'owner'],
  ['(POST|PUT)', `/api/(delivery-zones|shipping-rates)(/${ID})?`, 'owner'],
  ['(GET|POST|PUT|DELETE)', `/api/admin-users(/${ID})?`, 'owner'],
  ['(POST|DELETE)', '/api/preview-links', 'owner']
].map(([method, path, level]) => ({
  method: new RegExp(`^${method}$`),
  path: new RegExp(`^${path}$`, 'i'), // Express ignores capitals too
  level
}));

const getAccessLevel = (method, path) => {
  const verb = method === 'HEAD' ? 'GET' : method;
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const rule = RULES.find((r) => r.method.test(verb) && r.path.test(clean));
  return rule ? rule.level : 'admin';
};

module.exports = { getAccessLevel };
