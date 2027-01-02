// Looks at every answer before it leaves: hides internal error text, remembers server errors,
// and writes changes made by an admin to the activity log.
const { MonitorService } = require('../services/monitorService');
const { getAccessLevel } = require('./accessPolicy');

const GENERAL = 'Something went wrong. Please try again.';
const READABLE = [
  [/duplicate key/i, 'This name, code or number is already in use.'],
  [/update or delete on table .* violates foreign key/i, 'This is still used somewhere else, so it cannot be removed.'],
  [/violates foreign key/i, 'The chosen item does not exist anymore. Reload the page and try again.'],
  [/violates not-null/i, 'A required field is empty.'],
  [/violates check constraint/i, 'One of the values is not allowed.'],
  [/invalid input (syntax|value)|out of range|too long for type/i, 'One of the values has the wrong format.']
];
const INTERNAL = /database|supabase|postg|storage \w+ error|env var|schema|relation "|column|fetch failed|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|timeout|aborted|cannot read|is not a function|not defined|not iterable|unexpected token|api error|queue|^internal server error$/i;

const clean = (text) => {
  if (typeof text !== 'string') return text;
  const readable = READABLE.find(([pattern]) => pattern.test(text));
  if (readable) return readable[1];
  return INTERNAL.test(text) ? GENERAL : text;
};

// The owner needs the exact answer of the mail server to fix the mail settings.
const isExact = (path) => path.toLowerCase().startsWith('/api/settings/test-smtp');

const VERBS = { POST: 'Added', PUT: 'Changed', PATCH: 'Changed', DELETE: 'Deleted' };
const SPECIAL = [
  [/\/admin-auth\/login$/, 'Logged in'],
  [/\/admin-auth\/change-/, 'Changed own login'],
  [/\/admin-auth\/two-step/, 'Changed two-step login'],
  [/\/worldline\/refund$/, 'Refunded'],
  [/\/preview-links$/, 'Made a private shop link', 'POST'],
  [/\/preview-links$/, 'Closed all private shop links', 'DELETE'],
  [/\/mark-paid-cod$/, 'Marked as paid'],
  [/\/orders\/\d+\/status$/, 'Changed status'],
  [/\/orders\/\d+\/archive$/, 'Archived or put back'],
  [/\/send-email$/, 'Sent email'],
  [/\/upload(-main|-gallery)?$|^\/api\/storage\/?$/, 'Uploaded picture', 'POST'],
  [/\/deleted-products\/\d+\/restore$/, 'Restored product'],
  [/\/storage\/restore$/, 'Restored pictures']
];
// Reads that use POST, and the scheduler.
const NOT_LOGGED = /\/(email-queue\/process|validate|validate-address|rates|test-smtp|checkout-status|hosted-checkout)$/;
const SECRET = /password|secret|code$|token/i;

const describeActivity = (req, path, body) => {
  const special = SPECIAL.find(([pattern, , method]) => pattern.test(path) && (!method || method === req.method));
  const [, area = '', id] = path.match(/^\/api\/([\w-]+)(?:\/(\d+|[0-9a-f-]{36}))?/i) || [];
  const sent = req.body && typeof req.body === 'object' ? req.body : {};
  const saved = body?.data && typeof body.data === 'object' ? body.data : {};
  const name = [sent, saved].map((item) => item.name || item.title || item.code || item.question || item.email || item.store_name || item.order_code).find(Boolean);
  const number = id || sent.orderId || saved.id;
  const fields = sent.status && /\/status$/.test(path)
    ? `to ${sent.status}`
    : Object.keys(sent).filter((key) => !SECRET.test(key)).join(', ');
  return {
    action: special ? special[1] : VERBS[req.method],
    subject: [area.replace(/-/g, ' '), number ? `#${number}` : '', name ? `"${name}"` : ''].filter(Boolean).join(' '),
    details: ['POST', 'PUT', 'PATCH'].includes(req.method) ? fields : ''
  };
};

const replies = (req, res, next) => {
  // Routers shorten req.path while they work, so the full path is read now.
  const path = req.path.replace(/(.)\/+$/, '$1');
  const send = res.json.bind(res);
  res.json = (body) => {
    const isError = res.statusCode >= 400;
    const works = [];
    if (res.statusCode >= 500 && res.statusCode !== 503) {
      const reason = body?.error || body?.message || GENERAL;
      const route = `${req.method} ${path.replace(/\/(\d+|[0-9a-f-]{36})(?=\/|$)/g, '/:id')}`;
      works.push(MonitorService.reportProblem(`route ${route}`, `The backend failed at ${route}`, res.locals.reason || reason));
    }
    const admin = req.admin || (/\/admin-auth\/login$/i.test(path) ? body?.data?.admin : null);
    if (!isError && admin && VERBS[req.method] && !NOT_LOGGED.test(path)) {
      const { action, subject, details } = describeActivity(req, path, body);
      works.push(MonitorService.logActivity(admin, action, subject, details));
    }
    let answer = body;
    if (isError && body && typeof body === 'object' && !isExact(path)) {
      const error = clean(body.error);
      if (error !== body.error) console.error(`${req.method} ${path}:`, body.error);
      answer = { ...body, ...(body.error === undefined ? {} : { error }), ...(body.message === undefined ? {} : { message: clean(body.message) }) };
    }
    if (getAccessLevel(req.method, path) !== 'public') res.setHeader('Cache-Control', 'no-store');
    if (!works.length) return send(answer);
    // On Vercel the server may stop right after the answer, so saving comes first.
    Promise.allSettled(works).then(() => send(answer));
    return res;
  };
  next();
};

module.exports = { clean, replies };
