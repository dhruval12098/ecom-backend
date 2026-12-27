// Sends the waiting order emails. Every email is claimed first, so two runs never send it twice.
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { EmailService } = require('./emailService');
const { MonitorService } = require('./monitorService');
const { OrdersService } = require('./ordersService');

const MINUTE = 60 * 1000;
const MAX_ATTEMPTS = 5;
const WAIT_MINUTES = [2, 10, 60, 240];
// A run that was stopped halfway leaves its email claimed. After this time it is tried again.
const STUCK_MINUTES = 15;

const jobs = () => createAdminClient().from('email_jobs');
const check = ({ data, error }) => {
  if (error) throw new Error(`Queue failed: ${error.message}`);
  return data;
};
const now = () => new Date().toISOString();

const SENDERS = {
  order_confirmation: ({ order, payment, payload }) =>
    EmailService.sendOrderConfirmation({ order, items: order?.items || [], payment, includeInvoicePdf: Boolean(payload.includeInvoicePdf) }),
  order_cancellation: ({ order }) => EmailService.sendOrderCancellation({ order }),
  status_update: ({ order, payload }) =>
    EmailService.sendOrderStatusUpdate({ order, status: payload.status || order?.status, note: payload.note || '' }),
  owner_new_order: ({ order }) => EmailService.sendOwnerNewOrderAlert({ order }),
  owner: ({ order }) => EmailService.sendOwnerNewOrderAlert({ order }),
  payment_failed: ({ order }) => EmailService.sendPaymentFailed({ order }),
  order_refund: ({ order, payment }) => EmailService.sendOrderRefund({ order, payment })
};

const sendJob = async (job) => {
  const send = SENDERS[job.job_type];
  if (!send) return 'Unknown job type';
  try {
    const order = await OrdersService.getOrderById(job.order_id);
    const result = await send({ order, payment: (order?.payments || [])[0] || null, payload: job.payload || {} });
    return result?.sent ? null : result?.reason || 'Email send skipped';
  } catch (error) {
    return error?.message || 'Unknown queue error';
  }
};

const processJob = async (job) => {
  const claimed = check(await jobs().update({ status: 'processing', updated_at: now() })
    .eq('id', job.id).in('status', ['pending', 'retry']).select('id'));
  if (!claimed.length) return null;

  const reason = await sendJob(job);
  if (!reason) {
    check(await jobs().update({ status: 'sent', last_error: null, updated_at: now() }).eq('id', job.id));
    return { id: job.id, status: 'sent' };
  }
  const attempts = Number(job.attempts || 0) + 1;
  const status = attempts >= MAX_ATTEMPTS ? 'failed' : 'retry';
  check(await jobs().update({
    status, attempts, last_error: reason, updated_at: now(),
    next_attempt_at: new Date(Date.now() + (WAIT_MINUTES[attempts - 1] || 0) * MINUTE).toISOString()
  }).eq('id', job.id));
  if (status === 'failed') {
    await MonitorService.reportProblem(`email ${job.id}`, `An email for order #${job.order_id} could not be sent (${job.job_type})`, reason);
  }
  return { id: job.id, status, reason };
};

class EmailQueueService {
  static async process(limitValue) {
    const limit = Math.min(50, Math.max(1, Number(limitValue) || 10));
    check(await jobs().update({ status: 'retry', updated_at: now() })
      .eq('status', 'processing').lte('updated_at', new Date(Date.now() - STUCK_MINUTES * MINUTE).toISOString()));
    const waiting = check(await jobs().select('*').in('status', ['pending', 'retry']).lte('next_attempt_at', now())
      .order('id', { ascending: true }).limit(limit));
    const results = [];
    for (const job of waiting) {
      const result = await processJob(job);
      if (result) results.push(result);
    }
    return { processed: results.length, results };
  }
}

module.exports = { EmailQueueService };
