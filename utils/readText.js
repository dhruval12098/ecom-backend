const { ShopError } = require('./shopError');

const wrong = (message) => new ShopError(message, { status: 400, code: 'text' });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Text from a visitor, not longer than is normal. */
const readText = (value, label, max) => {
  const text = value === undefined || value === null ? '' : String(value).trim();
  if (text.length > max) throw wrong(`${label} is too long (at most ${max} characters)`);
  return text || null;
};

const readEmail = (value) => {
  const email = readText(value, 'The email address', 254);
  if (!email || !EMAIL.test(email)) throw wrong('Please enter a valid email address');
  return email;
};

/** A link for a button or picture: a page of the shop, or a normal web, mail or phone address. Never a script. */
const readLink = (value) => {
  const link = readText(value, 'The link', 2000);
  // Browsers skip spaces and control characters inside the first part.
  // eslint-disable-next-line no-control-regex
  const scheme = link?.replace(/[\u0000-\u0020]/g, '').match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase();
  if (scheme && ['javascript', 'data', 'vbscript', 'file'].includes(scheme)) throw wrong('This link is not allowed. Use a page of the shop or an address that starts with https://');
  return link;
};

module.exports = { readText, readEmail, readLink };
