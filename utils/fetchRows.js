const TIMEOUT_MS = 20 * 1000;
const PAGE = 1000;
const MOST_PAGES = 100;

/**
 * The fetch the database client uses.
 * Supabase never gives more than 1000 rows at once and does not say that it left some out. So when a list without
 * a limit comes back full, the rest is read as well. Otherwise a year report would miss orders without anyone noticing.
 */
const fetchRows = async (url, options = {}) => {
  // Without a time limit, one hanging answer would keep a shopper waiting forever.
  const ask = (address) => fetch(address, { ...options, signal: options.signal || AbortSignal.timeout(TIMEOUT_MS) });
  const first = await ask(url);
  const address = new URL(url);
  const isList = (options.method || 'GET') === 'GET' && address.pathname.startsWith('/rest/v1/') && !address.searchParams.has('limit');
  if (!isList || !first.ok) return first;

  const text = await first.text();
  const answer = (body) => new Response(body, { status: first.status, headers: { 'Content-Type': 'application/json' } });
  // Almost every answer is short. Reading it as rows is only needed for one that can be full.
  if (text.length < PAGE * 2 || !text.startsWith('[')) return answer(text);
  const rows = JSON.parse(text);
  let last = rows.length;
  for (let page = 1; last === PAGE && page < MOST_PAGES; page += 1) {
    address.searchParams.set('offset', String(page * PAGE));
    address.searchParams.set('limit', String(PAGE));
    const next = await ask(address);
    if (!next.ok) return next;
    const more = await next.json();
    rows.push(...more);
    last = more.length;
  }
  return answer(rows.length === PAGE ? text : JSON.stringify(rows));
};

module.exports = { fetchRows };
