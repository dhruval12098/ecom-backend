const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readByIds } = require('../utils/readByIds');

class PaymentsService {
  static async listPayments(filters = {}) {
    const adminClient = createAdminClient();
    let query = adminClient.from('payments').select('*').order('created_at', { ascending: false });

    if (filters.order_id) query = query.eq('order_id', filters.order_id);

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    const orders = await readByIds((data || []).map((payment) => payment.order_id), (ids) =>
      adminClient.from('orders').select('id, customer_name').in('id', ids));
    const names = new Map(orders.map((order) => [order.id, order.customer_name]));
    return (data || []).map((payment) => ({ ...payment, customer_name: names.get(payment.order_id) || null }));
  }

  static async markCodOrderPaid(orderId) {
    const adminClient = createAdminClient();
    const parsedOrderId = Number(orderId);
    if (!Number.isFinite(parsedOrderId)) {
      throw new Error('Invalid order ID');
    }

    const { data: payment, error: paymentError } = await adminClient
      .from('payments')
      .select('*')
      .eq('order_id', parsedOrderId)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (paymentError) {
      throw new Error(`Database error: ${paymentError.message}`);
    }
    if (!payment) {
      throw new Error('Payment not found for this order');
    }

    const methodValue = String(payment.method || '').trim().toLowerCase();
    const isCod =
      methodValue === 'cod' ||
      methodValue.includes('cash') ||
      methodValue.includes('cash on delivery');

    if (!isCod) {
      throw new Error('Only COD payments can be marked paid manually');
    }

    const currentStatus = String(payment.status || '').trim().toLowerCase();
    if (currentStatus === 'cancelled') throw new Error('This order is cancelled');
    if (currentStatus === 'paid') {
      return {
        ...payment,
        already_paid: true
      };
    }

    const { data: updated, error: updateError } = await adminClient
      .from('payments')
      .update({
        status: 'paid'
      })
      .eq('id', payment.id)
      .neq('status', 'paid')
      .select('*')
      .maybeSingle();

    if (updateError) {
      throw new Error(`Database error: ${updateError.message}`);
    }

    // Someone else pressed the button a moment earlier.
    if (!updated) return { ...payment, status: 'paid', already_paid: true };

    return {
      ...updated,
      already_paid: false
    };
  }
}

module.exports = { PaymentsService };
