const crypto = require('crypto');
const onlinePaymentsSdk = require('onlinepayments-sdk-nodejs');

function getEnv(name, fallback = undefined) {
  const value = process.env[name];
  if (value !== undefined && value !== '') return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required env var: ${name}`);
}

const currencyCode = () => process.env.WORLDLINE_CURRENCY_CODE || 'EUR';

// The SDK waits forever by itself. A refund without an answer is handled as "unknown", never as "refused".
const TIMEOUT_MS = 25 * 1000;
async function ask(request) {
  let timer;
  const tooLate = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Worldline gave no answer in time')), TIMEOUT_MS);
  });
  try {
    return onlinePaymentsSdk.assertSuccess(await Promise.race([request, tooLate])).body;
  } finally {
    clearTimeout(timer);
  }
}

let sdkClient = null;
function getSdkClient() {
  if (sdkClient) return sdkClient;

  const apiKeyId = getEnv('WORLDLINE_API_KEY');
  const secretApiKey = getEnv('WORLDLINE_API_SECRET');
  const baseUrl = getEnv('WORLDLINE_API_BASE_URL');
  const integrator = process.env.WORLDLINE_INTEGRATOR || 'EcomBackend';

  const url = new URL(baseUrl);
  const scheme = url.protocol.replace(':', '') || 'https';
  const host = url.hostname;
  const port = url.port ? Number(url.port) : undefined;

  sdkClient = onlinePaymentsSdk.init({
    apiKeyId,
    secretApiKey,
    host,
    scheme,
    port,
    integrator
  });

  return sdkClient;
}

// https://docs.direct.worldline-solutions.com/en/integration/api-developer-guide/statuses
const STATUS_BY_CODE = {
  1: 'failed', 2: 'failed', 57: 'failed', 59: 'failed', 6: 'failed', 93: 'failed',
  5: 'paid', 9: 'paid', 95: 'paid',
  7: 'refunded', 8: 'refunded', 85: 'refunded',
  81: 'refund_pending', 82: 'refund_pending',
  83: 'refund_failed'
};
const STATUS_BY_NAME = {
  CANCELLED: 'failed', REJECTED: 'failed', REJECTED_CAPTURE: 'failed', CANCELLED_BY_CONSUMER: 'failed',
  PENDING_CAPTURE: 'paid', CAPTURED: 'paid', PAID: 'paid', COMPLETED: 'paid',
  REFUNDED: 'refunded', REFUND_REQUESTED: 'refund_pending', REJECTED_REFUND: 'refund_failed'
};

// Anything we do not know stays "pending": no goods are sent and no order is cancelled on a guess.
function readStatus(entry) {
  return (
    STATUS_BY_CODE[entry?.statusOutput?.statusCode] ||
    (entry?.statusOutput?.statusCode ? 'pending' : STATUS_BY_NAME[String(entry?.status || '').toUpperCase()]) ||
    'pending'
  );
}

async function createHostedCheckout({ orderId, amountCents, returnUrl, sessionMinutes }) {
  const merchantId = getEnv('WORLDLINE_PSPID');
  const body = {
    order: {
      amountOfMoney: { amount: amountCents, currencyCode: currencyCode() },
      references: { merchantReference: String(orderId) }
    },
    hostedCheckoutSpecificInput: { returnUrl, sessionTimeout: sessionMinutes },
    cardPaymentMethodSpecificInput: { authorizationMode: 'SALE' }
  };
  const client = getSdkClient();
  return ask(client.hostedCheckout.createHostedCheckout(merchantId, body));
}

async function getHostedCheckout(hostedCheckoutId) {
  const merchantId = getEnv('WORLDLINE_PSPID');
  const client = getSdkClient();
  return ask(client.hostedCheckout.getHostedCheckout(merchantId, String(hostedCheckoutId)));
}

async function getPayment(paymentId) {
  const merchantId = getEnv('WORLDLINE_PSPID');
  const client = getSdkClient();
  return ask(client.payments.getPayment(merchantId, String(paymentId)));
}

async function getRefunds(paymentId) {
  const merchantId = getEnv('WORLDLINE_PSPID');
  const client = getSdkClient();
  return ask(client.refunds.getRefunds(merchantId, String(paymentId)));
}

async function refundPayment({ paymentId, amountCents, idempotenceKey }) {
  const merchantId = getEnv('WORLDLINE_PSPID');
  const client = getSdkClient();
  const body = {
    amountOfMoney: { amount: amountCents, currencyCode: currencyCode() },
    reason: 'Customer refund'
  };
  return ask(client.payments.refundPayment(merchantId, String(paymentId), body, {
    idempotence: { key: idempotenceKey }
  }));
}

function verifyWebhookSignature({ rawBody, signature, secret }) {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

module.exports = {
  createHostedCheckout,
  getHostedCheckout,
  getPayment,
  getRefunds,
  refundPayment,
  currencyCode,
  readStatus,
  verifyWebhookSignature
};
