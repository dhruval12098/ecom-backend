// Local stand-in for the Worldline Direct API (127.0.0.1 only). Test use only.
// JSON shapes follow the installed SDK's type definitions and the official docs:
//   docs.direct.worldline-solutions.com  > webhooks, statuses, hosted-checkout-page
const http = require('http');
const crypto = require('crypto');

const state = { checkouts: {}, payments: {}, refunds: {}, calls: [], n: 4000 };
function reset() {
  Object.assign(state, { checkouts: {}, payments: {}, refunds: {}, calls: [], broken: false, brokenRefunds: false, refuseRefunds: false });
}

const STATUS = {
  CAPTURED: { statusCategory: 'COMPLETED', statusCode: 9, isAuthorized: false, isCancellable: false, isRefundable: true },
  REJECTED: { statusCategory: 'UNSUCCESSFUL', statusCode: 2, isAuthorized: false, isCancellable: false, isRefundable: false },
  REDIRECTED: { statusCategory: 'PENDING_CONNECT_OR_3RD_PARTY', statusCode: 46, isAuthorized: false, isCancellable: false, isRefundable: false },
  AUTHORIZATION_REQUESTED: { statusCategory: 'PENDING_CONNECT_OR_3RD_PARTY', statusCode: 51, isAuthorized: false, isCancellable: false, isRefundable: false },
  CAPTURE_REQUESTED: { statusCategory: 'PENDING_CONNECT_OR_3RD_PARTY', statusCode: 91, isAuthorized: false, isCancellable: false, isRefundable: false }
};

function paymentBody(p) {
  return {
    id: p.id,
    status: p.status,
    statusOutput: STATUS[p.status],
    hostedCheckoutSpecificOutput: { hostedCheckoutId: p.hostedCheckoutId },
    paymentOutput: {
      amountOfMoney: { amount: p.amount, currencyCode: p.currency },
      references: { merchantReference: p.merchantReference },
      paymentMethod: 'card',
      cardPaymentMethodSpecificOutput: {
        paymentProductId: 1,
        card: { cardNumber: '************0000', expiryDate: '1230', bin: '000000' }
      }
    }
  };
}

// What the shopper does on the hosted page.
function shopperPays(hostedCheckoutId, status = 'CAPTURED') {
  const c = state.checkouts[hostedCheckoutId];
  // Real ids look like "<number>_0" (seen in the test environment).
  c.attempts = (c.attempts ?? -1) + 1;
  const id = `${hostedCheckoutId}_${c.attempts}`;
  const p = { id, status, hostedCheckoutId, amount: c.amount, currency: c.currency, merchantReference: c.merchantReference };
  state.payments[id] = p;
  c.paymentId = id;
  c.status = 'PAYMENT_CREATED';
  return p;
}
function shopperCancels(hostedCheckoutId) { state.checkouts[hostedCheckoutId].status = 'CANCELLED_BY_CONSUMER'; }

const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const unknown = (res) => send(res, 404, { errorId: 'x', errors: [{ id: 'UNKNOWN_PAYMENT_ID', httpStatusCode: 404 }] });

const server = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : null;
    const path = req.url.replace(/\?.*$/, '').replace(/^\/v2\/[^/]+/, '');
    state.calls.push({ method: req.method, path, body, idempotenceKey: req.headers['x-gcs-idempotence-key'] || null });
    let m;
    if (state.broken || (state.brokenRefunds && /\/refund$/.test(path))) return send(res, 503, { errors: [{ id: 'DOWN' }] });
    if (req.method === 'POST' && path === '/hostedcheckouts') {
      const id = String(++state.n);
      state.checkouts[id] = {
        status: 'IN_PROGRESS',
        amount: body.order.amountOfMoney.amount,
        currency: body.order.amountOfMoney.currencyCode,
        merchantReference: body.order.references.merchantReference,
        input: body.hostedCheckoutSpecificInput
      };
      return send(res, 201, { hostedCheckoutId: id, RETURNMAC: crypto.randomUUID(), redirectUrl: `${process.env.FAKE_PAY_URL || 'http://127.0.0.1'}/pay/${id}` });
    }
    if ((m = path.match(/^\/hostedcheckouts\/([^/]+)$/))) {
      const c = state.checkouts[m[1]];
      if (!c) return send(res, 404, { errors: [{ id: 'UNKNOWN_HOSTED_CHECKOUT_ID', httpStatusCode: 404 }] });
      const out = { status: c.status };
      if (c.paymentId) out.createdPaymentOutput = { payment: paymentBody(state.payments[c.paymentId]) };
      return send(res, 200, out);
    }
    if ((m = path.match(/^\/payments\/([^/]+)\/refunds$/))) {
      if (!state.payments[m[1]]) return unknown(res);
      return send(res, 200, { refunds: state.refunds[m[1]] || [] });
    }
    if (req.method === 'POST' && (m = path.match(/^\/payments\/([^/]+)\/refund$/))) {
      const p = state.payments[m[1]];
      if (!p) return unknown(res);
      const done = (state.refunds[m[1]] || []).reduce((t, x) => t + x.refundOutput.amountOfMoney.amount, 0);
      // Seen in the test environment: refunding more than was captured gives HTTP 400.
      if (state.refuseRefunds || done + body.amountOfMoney.amount > p.amount) {
        return send(res, 400, { errors: [{ id: 'ACTION_NOT_ALLOWED_ON_TRANSACTION', errorCode: '50001127', httpStatusCode: 400 }] });
      }
      const r = { id: `${m[1]}-r`, status: 'REFUND_REQUESTED', statusOutput: { statusCategory: 'PENDING_CONNECT_OR_3RD_PARTY', statusCode: 81 }, refundOutput: { amountOfMoney: body.amountOfMoney } };
      (state.refunds[m[1]] = state.refunds[m[1]] || []).push(r);
      return send(res, 201, r);
    }
    if ((m = path.match(/^\/payments\/([^/]+)$/))) {
      const p = state.payments[m[1]];
      return p ? send(res, 200, paymentBody(p)) : unknown(res);
    }
    send(res, 404, { errors: [{ id: 'NOT_FOUND' }] });
  });
});

// Official webhook body: a JSON ARRAY with one event (see the docs' live examples).
function webhookEvent(p, type) {
  return {
    apiVersion: 'v1', created: new Date().toISOString(), id: crypto.randomUUID(), merchantId: 'TESTMID',
    type: type || `payment.${p.status.toLowerCase()}`,
    payment: paymentBody(p)
  };
}
const sign = (raw, secret) => crypto.createHmac('sha256', secret).update(raw).digest('base64');

module.exports = { server, state, reset, shopperPays, shopperCancels, webhookEvent, paymentBody, sign };
