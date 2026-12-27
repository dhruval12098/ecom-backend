// Card payments for orders. What Worldline says now always decides; messages and page visits only
// make us ask. The database function apply_payment_result saves the answer exactly once.
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { MonitorService } = require('./monitorService');
const { OrdersService, callDatabase } = require('./ordersService');
const { toCents } = require('./pricingService');
const worldline = require('./worldlineService');
const { ShopError, fromDatabase } = require('../utils/shopError');

const MINUTE = 60 * 1000;
const SESSION_MINUTES = 60;
// Stock is kept this long after the payment page closed, for a bank that answers late.
const GRACE_MINUTES = 15;
// An unpaid order can be paid again for one day, at the price it was placed for.
const RETRY_HOURS = 24;
const MAX_ATTEMPTS = 10;
const OPEN_PAYMENT = ['pending', 'failed', 'expired'];
const MONEY_IN = ['paid', 'partially_refunded', 'refund_started', 'refund_pending', 'refunded'];

const lower = (value) => String(value || '').trim().toLowerCase();
const isUnknown = (error) => error?.status === 404 || /^UNKNOWN_/.test(error?.body?.errors?.[0]?.id || '');
const orNull = (request) =>
  request.catch((error) => {
    if (isUnknown(error)) return null;
    throw error;
  });

const loadOrder = async (orderId) => {
  const db = createAdminClient();
  const [orders, payments] = await Promise.all([
    db.from('orders').select('id, status, total_amount, created_at').eq('id', orderId).maybeSingle(),
    db.from('payments').select('*').eq('order_id', orderId).order('id', { ascending: true }).limit(1).maybeSingle()
  ]);
  const error = orders.error || payments.error;
  if (error) throw fromDatabase(error);
  if (!orders.data || !payments.data) throw new ShopError('Order not found', { status: 404, code: 'missing' });
  return { order: orders.data, payment: payments.data };
};

const isCard = (payment) => lower(payment.method).startsWith('worldline');

const describe = (payment) => {
  const output = payment.paymentOutput || {};
  const card = output.cardPaymentMethodSpecificOutput;
  const brand = card?.card?.cardScheme || card?.card?.cardProductName || card?.card?.cardType || card?.card?.cardBrand;
  const type = output.paymentMethod || (card ? 'card' : null);
  const label = brand || type || card?.paymentProductId;
  return {
    worldline_payment_id: String(payment.id),
    method: label ? `WORLDLINE_${String(label).toUpperCase()}` : 'WORLDLINE',
    payment_brand: brand ? String(brand).toUpperCase() : null,
    payment_method_type: type ? String(type).toUpperCase() : null,
    payment_product_id:
      card?.paymentProductId ||
      output.redirectPaymentMethodSpecificOutput?.paymentProductId ||
      output.mobilePaymentMethodSpecificOutput?.paymentProductId ||
      null
  };
};

// Finds the payment behind an order: the one named by a message, the saved one, or the one on the payment page.
const findPayment = async (row, namedId) => {
  if (namedId) return { payment: await orNull(worldline.getPayment(namedId)) };
  if (row.worldline_payment_id && MONEY_IN.includes(lower(row.status))) {
    const payment = await orNull(worldline.getPayment(row.worldline_payment_id));
    if (payment) return { payment };
  }
  if (!row.transaction_id) return {};

  const page = await orNull(worldline.getHostedCheckout(row.transaction_id));
  if (page) return { page, payment: page.createdPaymentOutput?.payment || null };

  // The payment page is forgotten after a few hours; its payments are numbered <page>_0, <page>_1, …
  let last = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const payment = await orNull(worldline.getPayment(`${row.transaction_id}_${attempt}`));
    if (!payment) break;
    last = payment;
    if (worldline.readStatus(payment) === 'paid') break;
  }
  return { payment: last };
};

const sumOf = (refunds, status) =>
  refunds
    .filter((refund) => worldline.readStatus(refund) === status)
    .reduce((sum, refund) => sum + Number(refund.refundOutput?.amountOfMoney?.amount || 0), 0);

const readRefunds = async (payment, orderCents, row) => {
  const answer = await orNull(worldline.getRefunds(payment.id));
  const refunds = answer?.refunds || [];
  const done = sumOf(refunds, 'refunded');
  const waiting = sumOf(refunds, 'refund_pending');
  const refunded = { refunded_amount: done / 100 };
  if (done && done >= orderCents) return { result: 'refunded', ...refunded };
  if (waiting && done + waiting >= orderCents) return { result: 'refund_pending', ...refunded };
  if (refunds.length && !waiting && ['refund_started', 'refund_pending'].includes(lower(row.status))
    && refunds.some((refund) => worldline.readStatus(refund) === 'refund_failed')) {
    return { result: 'refund_failed', ...refunded };
  }
  if (done) return { result: 'partially_refunded', ...refunded };
  return null;
};

const readResult = async ({ order, payment: row }, { payment, page }) => {
  if (!payment) return { result: page ? worldline.readStatus(page) : 'pending' };

  const details = describe(payment);
  const status = worldline.readStatus(payment);
  if (status === 'pending' || status === 'failed') return { result: status, details };

  // Money moved. It only counts for this order when reference, currency and amount all match.
  const output = payment.paymentOutput || {};
  const cents = toCents(order.total_amount);
  const matches =
    String(output.references?.merchantReference) === String(order.id) &&
    output.amountOfMoney?.currencyCode === worldline.currencyCode() &&
    Number(output.amountOfMoney?.amount) === cents;
  if (!matches) {
    console.error(`[order:${order.id}] payment ${payment.id} does not match the order`);
    return { result: 'review', details };
  }

  const isSaved = !row.worldline_payment_id || row.worldline_payment_id === details.worldline_payment_id;
  const refund = isSaved ? await readRefunds(payment, cents, row) : null;
  if (refund) {
    const { result, refunded_amount } = refund;
    return { result, details: { ...details, refunded_amount } };
  }
  return { result: status, details };
};

const reportPayment = async (orderId, result, saved) => {
  const problem =
    (result === 'review' && 'was paid with a different amount, currency or order number') ||
    (result === 'refund_failed' && 'could not be refunded by the bank') ||
    (result === 'paid' && lower(saved?.order_status) === 'cancelled' && 'was paid after it was cancelled');
  if (problem) {
    await MonitorService.reportProblem(`payment ${orderId}`, `Order #${orderId} ${problem}`, 'Open the order in the admin and check it in the Worldline portal.');
  }
};

class OrderPaymentsService {
  // source "message": a declined card is ignored, because the shopper can still try again on the payment page.
  static async sync(orderId, { source = 'visit', paymentId } = {}) {
    const loaded = await loadOrder(orderId);
    if (!isCard(loaded.payment)) return { status: lower(loaded.payment.status), order_status: loaded.order.status };
    const { result, details = {} } = await readResult(loaded, await findPayment(loaded.payment, paymentId));
    if (result === 'failed' && source === 'message') return { status: lower(loaded.payment.status), order_status: loaded.order.status };
    const saved = await callDatabase('apply_payment_result', { p_order_id: loaded.order.id, p_result: result, p_details: details });
    await reportPayment(loaded.order.id, result, saved);
    return saved;
  }

  static async startCheckout(orderId, returnUrl) {
    let { order, payment } = await loadOrder(orderId);
    if (!isCard(payment)) throw new ShopError('This order is not paid by card', { code: 'not_card' });

    if (payment.transaction_id && OPEN_PAYMENT.includes(lower(payment.status))) {
      await OrderPaymentsService.sync(orderId);
      ({ order, payment } = await loadOrder(orderId));
    }
    if (MONEY_IN.includes(lower(payment.status))) throw new ShopError('This order is already paid', { code: 'already_paid' });
    if (!OPEN_PAYMENT.includes(lower(payment.status))) throw new ShopError('This order can no longer be paid', { code: 'closed' });
    if (Date.now() - new Date(order.created_at).getTime() > RETRY_HOURS * 60 * MINUTE) {
      throw new ShopError('This order has expired. Please place a new order.', { code: 'expired' });
    }

    // Two tabs share one payment page, so one order cannot be paid twice.
    const isOpen = lower(payment.status) === 'pending' && payment.checkout_url
      && new Date(payment.checkout_expires_at).getTime() > Date.now() + 2 * MINUTE;
    if (isOpen && lower(order.status) === 'pending') {
      return { hostedCheckoutId: payment.transaction_id, redirectUrl: payment.checkout_url };
    }

    if (lower(order.status) === 'cancelled' && lower(payment.status) !== 'pending') {
      // Keeps the clean-up away while the new payment page is being made.
      const { error } = await createAdminClient().from('payments')
        .update({ checkout_expires_at: new Date().toISOString() }).eq('id', payment.id);
      if (error) throw fromDatabase(error);
      await callDatabase('set_order_status', {
        p_order_id: order.id, p_status: 'Pending', p_note: 'The customer tries to pay again', p_strict: true, p_notify: false
      });
    } else if (lower(order.status) !== 'pending') {
      throw new ShopError('This order can no longer be paid', { code: 'closed' });
    }

    const page = await worldline.createHostedCheckout({
      orderId: order.id, amountCents: toCents(order.total_amount), returnUrl, sessionMinutes: SESSION_MINUTES
    });
    const url = page.redirectUrl || (page.partialRedirectUrl ? `https://payment.${page.partialRedirectUrl}` : null);
    if (!page.hostedCheckoutId || !url) throw new Error('Worldline gave no payment page');

    // Only one of two simultaneous requests may save its page; the other uses the saved one.
    let save = createAdminClient().from('payments').update({
      transaction_id: page.hostedCheckoutId, status: 'pending', method: 'WORLDLINE', worldline_payment_id: null,
      checkout_url: url, checkout_expires_at: new Date(Date.now() + SESSION_MINUTES * MINUTE).toISOString()
    }).eq('id', payment.id).eq('status', payment.status);
    save = payment.transaction_id ? save.eq('transaction_id', payment.transaction_id) : save.is('transaction_id', null);
    const { data: saved, error } = await save.select('id');
    if (error) throw fromDatabase(error);
    if (saved.length) return { hostedCheckoutId: page.hostedCheckoutId, redirectUrl: url };

    ({ payment } = await loadOrder(orderId));
    if (lower(payment.status) !== 'pending' || !payment.checkout_url) throw new ShopError('Please try again', { code: 'busy' });
    return { hostedCheckoutId: payment.transaction_id, redirectUrl: payment.checkout_url };
  }

  static async refund(orderId) {
    await OrderPaymentsService.sync(orderId);
    const claimed = await callDatabase('start_refund', { p_order_id: orderId });
    if (!claimed) throw new ShopError('This order has no payment to refund, or the refund is already running.', { code: 'no_refund' });

    const release = () =>
      createAdminClient().from('payments')
        .update({ status: claimed.refunded_amount > 0 ? 'partially_refunded' : 'paid' })
        .eq('id', claimed.id).eq('status', 'refund_started');
    const amountCents = toCents(claimed.amount) - toCents(claimed.refunded_amount);
    if (!claimed.worldline_payment_id) {
      await release();
      throw new ShopError('The payment could not be found at Worldline', { status: 422, code: 'no_payment' });
    }

    let refund;
    try {
      refund = await worldline.refundPayment({
        paymentId: claimed.worldline_payment_id, amountCents, idempotenceKey: `refund-${claimed.id}-${toCents(claimed.refunded_amount)}-${amountCents}`
      });
    } catch (error) {
      // A clear "no" from Worldline: nothing was paid back. Without an answer we must not guess.
      if (error?.status >= 400 && error.status < 500) {
        await release();
        throw new ShopError('Worldline refused this refund. Check the payment in the Worldline portal.', { status: 422, code: 'refund_refused' });
      }
      console.error(`[order:${orderId}] refund answer unknown:`, error?.message || error);
      throw new ShopError('No answer from Worldline. Wait two minutes, press "Sync Payment", then check the refund.', { status: 502, code: 'refund_unknown' });
    }
    const isDone = worldline.readStatus(refund) === 'refunded';
    await callDatabase('apply_payment_result', {
      p_order_id: orderId,
      p_result: isDone ? 'refunded' : 'refund_pending',
      p_details: isDone ? { refunded_amount: claimed.amount } : {}
    });
    return { id: refund.id, status: isDone ? 'refunded' : 'refund_pending' };
  }

  // Gives stock and coupons back for card orders nobody paid. Paid and cash orders are never touched.
  static async expireUnpaid({ limit = 20 } = {}) {
    const db = createAdminClient();
    const closedBefore = new Date(Date.now() - GRACE_MINUTES * MINUTE).toISOString();
    const placedBefore = new Date(Date.now() - (SESSION_MINUTES + GRACE_MINUTES) * MINUTE).toISOString();
    const { data: orders, error } = await db.from('orders').select('id')
      .ilike('status', 'pending').lte('created_at', placedBefore).order('id', { ascending: true }).limit(500);
    if (error) throw fromDatabase(error);
    if (!orders.length) return { expired: 0 };
    const { data: payments, error: paymentsError } = await db.from('payments').select('*')
      .in('order_id', orders.map((order) => order.id)).in('status', ['Pending', ...OPEN_PAYMENT]).ilike('method', 'worldline%').order('id', { ascending: true });
    if (paymentsError) throw fromDatabase(paymentsError);

    const due = payments.filter((p) => !p.checkout_expires_at || new Date(p.checkout_expires_at) <= new Date(closedBefore)).slice(0, limit);
    const results = await Promise.allSettled(due.map(async (row) => {
      const loaded = await loadOrder(row.order_id);
      const found = await findPayment(loaded.payment);
      const { result, details = {} } = await readResult(loaded, found);
      // A bank that is still deciding is not "unpaid".
      if (result === 'pending' && found.payment) return false;
      await callDatabase('apply_payment_result', {
        p_order_id: row.order_id, p_result: ['pending', 'failed'].includes(result) ? 'expired' : result, p_details: details
      });
      return ['pending', 'failed'].includes(result);
    }));
    results.filter((r) => r.status === 'rejected').forEach((r) => console.error('Could not check an unpaid order:', r.reason?.message || r.reason));
    return { expired: results.filter((r) => r.value).length };
  }

  // The last item may be held by an order that was never paid: check those first, then try once more.
  static async placeOrder(payload, options) {
    try {
      return await OrdersService.createOrder(payload, options);
    } catch (error) {
      if (!['stock', 'coupon'].includes(error.code)) throw error;
      const { expired } = await OrderPaymentsService.expireUnpaid().catch(() => ({ expired: 0 }));
      if (!expired) throw error;
      return OrdersService.createOrder(payload, options);
    }
  }
}

module.exports = { OrderPaymentsService };
