const express = require('express');
const { OrderPaymentsService } = require('../../../services/orderPaymentsService');
const { verifyWebhookSignature } = require('../../../services/worldlineService');
const { ShopError, sendError } = require('../../../utils/shopError');

const router = express.Router();

const readOrderId = (value) => {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new ShopError('Invalid order', { status: 400, code: 'order' });
  return id;
};

// Opens the payment page. The amount always comes from the saved order.
// POST /api/worldline/hosted-checkout
router.post('/hosted-checkout', async (req, res) => {
  try {
    const orderId = readOrderId(req.body?.order?.id);
    const returnBase = process.env.WORLDLINE_RETURN_URL || 'http://localhost:3000/checkout/confirmation';
    const data = await OrderPaymentsService.startCheckout(orderId, `${returnBase}?orderId=${orderId}`);
    res.json({ success: true, data });
  } catch (error) {
    sendError(res, error, 'Failed to create hosted checkout');
  }
});

// GET /api/worldline/checkout-status?orderId=123
router.get('/checkout-status', async (req, res) => {
  try {
    const { status, order_status: orderStatus } = await OrderPaymentsService.sync(readOrderId(req.query.orderId));
    // Avoid stale status during payment return/polling.
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.json({ success: true, status: String(status).toLowerCase(), order_status: orderStatus });
  } catch (error) {
    sendError(res, error, 'Failed to fetch hosted checkout status');
  }
});

// Refund payment (everything that was not paid back yet)
// POST /api/worldline/refund
router.post('/refund', async (req, res) => {
  try {
    res.json({ success: true, data: await OrderPaymentsService.refund(readOrderId(req.body?.orderId)) });
  } catch (error) {
    sendError(res, error, 'Refund failed');
  }
});

const readEvents = (body) =>
  (Array.isArray(body) ? body : [body])
    .map((event) => event?.payment || event?.refund)
    .map((entry) => ({
      paymentId: entry?.id ? String(entry.id) : null,
      orderId: Number(
        entry?.paymentOutput?.references?.merchantReference ?? entry?.refundOutput?.references?.merchantReference
      )
    }))
    .filter(({ orderId }) => Number.isSafeInteger(orderId) && orderId > 0);

// Worldline sends a JSON list of events. A message only tells us to look; the state itself is read from Worldline.
// POST /api/worldline/webhook
router.post('/webhook', async (req, res) => {
  try {
    const keyId = process.env.WORLDLINE_WEBHOOK_KEY;
    const secret = process.env.WORLDLINE_WEBHOOK_SECRET;
    if (!keyId || !secret) throw new Error('Webhook credentials not configured');
    const isGenuine =
      req.get('X-GCS-KeyId') === keyId &&
      verifyWebhookSignature({ rawBody: req.rawBody, signature: req.get('X-GCS-Signature'), secret });
    if (!isGenuine) return res.status(401).json({ success: false, message: 'Invalid webhook signature' });

    for (const { orderId, paymentId } of readEvents(req.body)) {
      try {
        await OrderPaymentsService.sync(orderId, { source: 'message', paymentId });
      } catch (error) {
        // An order we do not have will not appear later, so asking for a repeat is useless.
        if (error.code !== 'missing') throw error;
        console.error(`Webhook for unknown order ${orderId}`);
      }
    }
    return res.status(200).json({ success: true, received: true });
  } catch (error) {
    // Worldline sends the message again after an error.
    return sendError(res, error, 'Webhook processing failed');
  }
});

// Endpoint verification (if Worldline sends a verification header)
router.get('/webhook', (req, res) => {
  const verification = req.get('X-GCS-Webhooks-Endpoint-Verification');
  if (verification) {
    return res.status(200).type('text/plain').send(verification);
  }
  res.json({ status: 'ok' });
});

module.exports = router;
