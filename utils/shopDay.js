const ZONE = 'Europe/Brussels';

/** How far the shop's clock is ahead of UTC at this moment, in milliseconds. It changes in March and October. */
const offsetAt = (moment) => {
  const [date, time] = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, dateStyle: 'short', timeStyle: 'medium' }).format(moment).split(' ');
  return Date.parse(`${date}T${time}Z`) - Math.floor(moment / 1000) * 1000;
};

/** The moment a day such as "2026-12-31" starts in the shop, or null when the text is not a day. */
const startOfShopDay = (day, daysLater = 0) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null;
  const midnight = Date.parse(`${day}T00:00:00Z`) + daysLater * 24 * 60 * 60 * 1000;
  return Number.isNaN(midnight) ? null : new Date(midnight - offsetAt(midnight - 60 * 60 * 1000)).toISOString();
};

module.exports = { startOfShopDay };
