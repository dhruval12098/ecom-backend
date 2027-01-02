// The catalogue is read by every visitor and changes a few times a day, so the same answer serves everyone for a moment.
// - Vercel's network keeps an answer for 30 seconds, and may give the old one while it fetches a new one.
// - Each server copy keeps it for CATALOG_CACHE_SECONDS, and visitors who ask at the same time share one database read.
// An admin always gets fresh data. Orders never use this: prices and stock are read again when an order is placed.
const PATHS = new RegExp(`^/api/(${[
  'menu', 'deals', 'hero-slides(/meta)?', 'trends(/meta)?', 'categories(/meta)?', 'subcategories', 'special-(categories|subcategories|category-labels)',
  'special-products(/\\d+)?', 'products/(slug/[^/]+|\\d+(/variants)?)', 'scheduled-pricing/active(-all)?', 'product-reviews/public',
  'homepage-sections', 'homepage-section-defs', 'announcement-bar(/meta)?', 'about-story', 'founders', 'leadership', 'contact/info', 'faqs',
  'docs(/[^/]+)?', 'shipping-rates', 'delivery-zones', 'settings'
].join('|')})/?$`, 'i');
const NETWORK = 'public, max-age=0, s-maxage=30, stale-while-revalidate=60';
const MOST = 500;

const answers = new Map();
const waiting = new Map();
const keepMs = () => Number(process.env.CATALOG_CACHE_SECONDS ?? 15) * 1000;
const forgetCatalog = () => {
  answers.clear();
  waiting.clear();
};

const catalogCache = async (req, res, next) => {
  if (req.admin && req.method !== 'GET') {
    res.on('finish', () => res.statusCode < 400 && forgetCatalog());
    return next();
  }
  if (req.method !== 'GET' || req.admin || !PATHS.test(req.path)) return next();

  const key = req.originalUrl;
  const ready = async () => {
    const answer = answers.get(key);
    return answer?.until > Date.now() ? answer.body : waiting.get(key);
  };
  const body = keepMs() ? await ready() : null;
  if (body) {
    res.set('Cache-Control', NETWORK);
    return res.type('json').send(body);
  }

  let share = () => {};
  if (keepMs()) waiting.set(key, new Promise((resolve) => { share = resolve; }));
  const mine = waiting.get(key);
  const send = res.json.bind(res);
  res.json = (data) => {
    if (res.statusCode === 200) {
      const text = JSON.stringify(data);
      // Not kept when an admin saved something while this was being read.
      if (keepMs() && waiting.get(key) === mine) {
        if (answers.size >= MOST) answers.clear();
        answers.set(key, { body: text, until: Date.now() + keepMs() });
      }
      res.set('Cache-Control', NETWORK);
      share(text);
    }
    return send(data);
  };
  res.on('close', () => {
    share(null);
    if (waiting.get(key) === mine) waiting.delete(key);
  });
  return next();
};

module.exports = { catalogCache, forgetCatalog };
