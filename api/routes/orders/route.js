const express = require('express');
const { readId } = require('../../../utils/readId');
const { OrdersService, callDatabase } = require('../../../services/ordersService');
const { EmailQueueService } = require('../../../services/emailQueueService');
const { EmailService } = require('../../../services/emailService');
const { MonitorService } = require('../../../services/monitorService');
const { loadCustomer } = require('../../../middleware/access');
const { clearOldCounts } = require('../../../middleware/rateLimit');
const { signOrderToken } = require('../../../middleware/auth');
const { PricingService } = require('../../../services/pricingService');
const { OrderPaymentsService } = require('../../../services/orderPaymentsService');
const { PreviewLinksService } = require('../../../services/previewLinksService');
const { WelcomeService } = require('../../../services/welcomeService');
const { sendError } = require('../../../utils/shopError');

const router = express.Router();

// GET /api/orders
router.get('/', async (req, res) => {
  try {
    if (!req.admin && !req.customer) {
      return res.json({ success: true, data: [], message: 'Orders fetched successfully' });
    }
    const page = Number(req.query.page);
    if (req.admin && page) {
      if (!Number.isInteger(page) || page < 1) return res.status(400).json({ success: false, error: 'Invalid page' });
      const { orders, total } = await OrdersService.listPage({
        page,
        pageSize: Math.min(100, Math.max(1, Math.trunc(Number(req.query.pageSize)) || 10)),
        search: String(req.query.search || '').trim().slice(0, 100),
        status: String(req.query.status || '').trim(),
        cashOnly: req.query.method === 'cod',
        isArchived: req.query.archived === '1'
      });
      return res.json({ success: true, data: orders, total, message: 'Orders fetched successfully' });
    }
    const { status, email, phone, customerId } = req.admin
      ? req.query
      : { status: req.query.status, customerId: req.customer.id };
    const data = await OrdersService.listOrders({
      status,
      email,
      phone,
      customer_id: customerId ? Number(customerId) : undefined,
      withItems: !req.admin
    });
    res.json({
      success: true,
      data,
      message: 'Orders fetched successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch orders'
    });
  }
});

// GET /api/orders/new-count?since=<moment>: for the number next to "Orders" in the admin menu
router.get('/new-count', async (req, res) => {
  const since = new Date(Number(req.query.since) || String(req.query.since || ''));
  if (Number.isNaN(since.getTime())) return res.status(400).json({ success: false, error: 'Invalid moment' });
  try {
    res.json({ success: true, data: { count: await OrdersService.countSince(since.toISOString()) } });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message, message: 'Failed to count orders' });
  }
});

// GET /api/orders/:id
router.get('/:id', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    const order = await OrdersService.getOrderById(id);
    const data = { ...order, items: await OrdersService.withPictures(order.items) };
    // Avoid stale status during payment return/polling.
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.json({
      success: true,
      data,
      message: 'Order fetched successfully'
    });
  } catch (error) {
    if (error.message === 'Order not found') {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: 'Order not found'
      });
    }
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to fetch order'
    });
  }
});

// GET /api/orders/:id/invoice
router.get('/:id/invoice', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    const orderData = await OrdersService.getOrderById(id);
    const settings = await EmailService.getSmtpSettings();
    const payment = (orderData?.payments || [])[0] || null;
    const invoicePdf = await EmailService.buildInvoicePdfBuffer({
      order: orderData,
      items: orderData.items || [],
      payment,
      settings
    });
    const invoiceNumber = orderData?.order_code || orderData?.order_number || orderData?.id || id;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${invoiceNumber}.pdf"`);
    res.send(invoicePdf);
  } catch (error) {
    if (error.message === 'Order not found') {
      return res.status(404).json({
        success: false,
        error: 'Not found',
        message: 'Order not found'
      });
    }
    res.status(500).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to generate invoice'
    });
  }
});

// POST /api/orders/quote
// What this cart costs now, and everything that would stop the order.
router.post('/quote', async (req, res) => {
  try {
    const { items, coupon_code: couponCode, address, customer_email: email } = req.body || {};
    const hasPlace = address && ['address_postal_code', 'address_city'].some((field) => String(address[field] || '').trim());
    const data = await PricingService.quote({
      items,
      couponCode: String(couponCode || '').trim(),
      address: hasPlace ? address : null,
      // Only to check a discount code that is for one person or a first order.
      email: String(email || '').trim().slice(0, 254)
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, data });
  } catch (error) {
    sendError(res, error, 'Failed to work out the price');
  }
});

// POST /api/orders
// The browser says what to buy and where to send it. Prices, status, owner and number are decided here.
router.post('/', async (req, res) => {
  try {
    const customer = req.admin ? null : await loadCustomer(req);
    const data = await OrderPaymentsService.placeOrder(req.body, {
      customerId: customer?.id,
      // The owner, who looks at the closed shop through a private link, can try a whole order.
      mayOrderWhenClosed: async () => Boolean(req.admin) || PreviewLinksService.isValid(String(req.headers['x-preview-pass'] || ''))
    });
    res.status(201).json({
      success: true,
      data: { ...data, access_token: signOrderToken(data.order.id) },
      message: 'Order created successfully'
    });
  } catch (error) {
    sendError(res, error, 'Failed to create order');
  }
});

// POST /api/orders/:id/status
router.post('/:id/status', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    const { status, note } = req.body;
    if (!status) {
      return res.status(400).json({
        success: false,
        error: 'Status is required',
        message: 'Status is required'
      });
    }
    const updated = await OrdersService.updateOrderStatus(id, status, note);
    res.json({
      success: true,
      data: updated,
      message: 'Order status updated successfully'
    });
  } catch (error) {
    sendError(res, error, 'Failed to update order status');
  }
});

// One call every few minutes keeps the shop tidy. Each job runs even when another one fails.
async function runScheduledWork({ limitValue }) {
  const jobs = {
    'send order emails': () => EmailQueueService.process(limitValue),
    'send welcome codes': () => WelcomeService.sendWaiting(),
    'release unpaid orders': () => OrderPaymentsService.expireUnpaid(),
    'cancel old cash orders': () => callDatabase('cancel_old_cash_orders', {}),
    'clear old request counts': clearOldCounts,
    'clear old logs': () => MonitorService.cleanUp()
  };
  const names = Object.keys(jobs);
  const results = await Promise.allSettled(names.map((name) => jobs[name]()));
  for (const [index, { reason }] of results.entries()) {
    if (reason) await MonitorService.reportProblem(`job ${names[index]}`, `The scheduler could not ${names[index]}`, reason.message);
  }
  await MonitorService.mailProblems((problems) => EmailService.sendProblems(problems))
    .catch((error) => console.error('Could not mail the problems:', error.message));
  const [emails, , unpaid] = results;
  if (emails.reason) throw emails.reason;
  return { ...emails.value, expired_orders: unpaid.value?.expired ?? null };
}

// POST /api/orders/email-queue/process
router.post('/email-queue/process', async (req, res) => {
  try {
    const data = await runScheduledWork({
      limitValue: req.body?.limit || req.query?.limit
    });

    res.json({
      success: true,
      data,
      message: 'Email queue processed'
    });
  } catch (error) {
    res.status(error?.statusCode || 400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to process email queue'
    });
  }
});

// GET /api/orders/email-queue/process (for browser/manual ping + Vercel cron defaults)
router.get('/email-queue/process', async (req, res) => {
  try {
    const data = await runScheduledWork({
      limitValue: req.query?.limit
    });

    res.json({
      success: true,
      data,
      message: 'Email queue processed'
    });
  } catch (error) {
    res.status(error?.statusCode || 400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to process email queue'
    });
  }
});

// POST /api/orders/:id/send-email
router.post('/:id/send-email', async (req, res) => {
  try {
    const id = readId(req.params.id);
    if (isNaN(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid ID format',
        message: 'ID must be a number'
      });
    }
    const { includeInvoicePdf } = req.body || {};
    const orderData = await OrdersService.getOrderById(id);
    const payment = (orderData?.payments || [])[0] || null;
    const result = await EmailService.sendOrderConfirmation({
      order: orderData,
      items: orderData?.items || [],
      payment,
      includeInvoicePdf: Boolean(includeInvoicePdf)
    });
    if (result?.skipped) {
      return res.status(400).json({
        success: false,
        error: result.reason || 'Email not sent',
        message: 'Email not sent'
      });
    }
    res.json({
      success: true,
      message: 'Order confirmation email sent'
    });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: error.message || 'Internal server error',
      message: 'Failed to send email'
    });
  }
});

// POST /api/orders/:id/archive { archived: true | false } (owner). Orders are never deleted.
router.post('/:id(\\d+)/archive', async (req, res) => {
  try {
    const data = await OrdersService.setArchived(Number(req.params.id), req.body?.archived !== false, req.admin.email);
    res.json({ success: true, data });
  } catch (error) {
    sendError(res, error, 'Failed to archive order');
  }
});

module.exports = router;
