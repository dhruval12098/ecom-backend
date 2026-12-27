const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Makes every text inside an order or settings object safe to place in an HTML page.
const escapeHtml = (value) => {
  if (typeof value === 'string') return value.replace(/[&<>"']/g, (sign) => SIGNS[sign]);
  if (Array.isArray(value)) return value.map(escapeHtml);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, escapeHtml(item)]));
  }
  return value;
};

module.exports = { escapeHtml };
