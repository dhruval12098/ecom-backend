const { createAdminClient } = require('../supabase/config/supabaseClient');
const { CustomersService } = require('./customersService');
const { escapeLike } = require('../utils/escapeLike');
const { readByIds } = require('../utils/readByIds');
const { PricingService, toCents } = require('./pricingService');
const { SettingsService } = require('./settingsService');
const { ShopError, fromDatabase } = require('../utils/shopError');

const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'out for delivery', 'delivered', 'cancelled', 'refunded'];
const PAYMENT_METHODS = ['cod', 'worldline'];
const FINISHED = ['delivered', 'cancelled', 'refunded'];
const HAS_MONEY = ['paid', 'partially_refunded', 'refund_started', 'refund_pending'];
const lower = (value) => String(value || '').trim().toLowerCase();

/** Why an order cannot get this status by hand, or null. */
const statusProblem = (order, payment, after) => {
  if (order.archived_at) return 'This order is archived. Put it back in the list first.';
  if (lower(order.status) === 'refunded' || lower(payment?.status) === 'refunded') return 'This order was refunded, so its status can no longer be changed.';
  const isCard = lower(payment?.method).startsWith('worldline');
  const hasMoney = HAS_MONEY.includes(lower(payment?.status));
  if (after === 'refunded' && isCard) return 'Use the Refund button. It pays the customer back and changes the status by itself.';
  if (after === 'cancelled' && isCard && hasMoney) return 'This order is paid by card. Use the Refund button: it pays the customer back and cancels the order.';
  // "review": the shop checked the payment at Worldline itself.
  if (isCard && !hasMoney && lower(payment.status) !== 'review' && !['pending', 'cancelled'].includes(after)) return 'This order is not paid yet. It is confirmed by itself as soon as the card payment arrives.';
  return null;
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_TEXT = 300;
const MAX_NOTE = 1000;

const callDatabase = async (name, args) => {
  const { data, error } = await createAdminClient().rpc(name, args);
  if (error) throw fromDatabase(error);
  return data;
};

const FIELD_NAMES = {
  customer_name: 'name', customer_email: 'email', customer_phone: 'phone', address_country: 'country',
  address_street: 'street', address_city: 'city', address_postal_code: 'postal code'
};
const readText = (payload, field, required, most = MAX_TEXT) => {
  const value = String(payload?.[field] ?? '').trim();
  if (!value && required) throw new ShopError(`Please fill in your ${FIELD_NAMES[field]}`, { status: 400, code: 'missing_field' });
  if (value.length > most) throw new ShopError('One of the fields is too long', { status: 400, code: 'too_long' });
  return value || null;
};

class OrdersService {
  static async enqueueEmailJob({ orderId, jobType, payload = {} }) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('email_jobs')
      .insert({
        order_id: orderId,
        job_type: jobType,
        payload,
        status: 'pending',
        attempts: 0,
        next_attempt_at: new Date().toISOString()
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Failed to queue email job: ${error.message}`);
    }

    return data;
  }

  static async ensureCustomer({ name, email, phone }) {
    const adminClient = createAdminClient();
    if (!email && !phone) return null;

    // Family members can share a phone, so the phone only decides when there is no email.
    const findExisting = async () => {
      const customers = adminClient.from('customers').select('*');
      const { data, error } = await (email
        ? customers.ilike('email', escapeLike(String(email).trim()))
        : customers.eq('phone', phone))
        .order('id', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) {
        throw new Error(`Database error: ${error.message}`);
      }
      return data || null;
    };

    const existing = await findExisting();
    if (existing) return existing;

    try {
      return await CustomersService.insertCustomer({
        full_name: name || null,
        email: email ? String(email).trim().toLowerCase() : null,
        phone: phone || null
      });
    } catch (error) {
      // Another request may have created the same customer a moment ago.
      const retry = await findExisting();
      if (retry) return retry;
      throw error;
    }
  }

  // The same request sent twice (double click, lost connection) gives back the first order.
  static async findByRequest(requestId) {
    const { data, error } = await createAdminClient().from('orders').select('id, status').eq('request_id', requestId).maybeSingle();
    if (error) throw fromDatabase(error);
    if (!data) return null;
    if (String(data.status).toLowerCase() !== 'pending') {
      throw new ShopError('This order was already handled. Please press the button again to place a new order.', { code: 'request_used' });
    }
    const { items, payments, status_history, ...order } = await OrdersService.getOrderById(data.id);
    return { order, items, payment: payments[0] || null };
  }

  static async createOrder(payload, { customerId = null, mayOrderWhenClosed = async () => false } = {}) {
    const requestId = UUID.test(payload?.request_id || '') ? payload.request_id : null;
    if (requestId) {
      const existing = await OrdersService.findByRequest(requestId);
      if (existing) return existing;
    }
    const { maintenance_enabled: isClosed } = await SettingsService.getSettings();
    if (isClosed && !(await mayOrderWhenClosed())) {
      throw new ShopError('The shop is closed at the moment, so orders cannot be placed.', { status: 503, code: 'closed' });
    }

    const method = String(payload?.payment?.method || '').trim().toLowerCase();
    if (!PAYMENT_METHODS.includes(method)) throw new ShopError('Please choose a payment method', { status: 400, code: 'payment_method' });

    const buyer = {
      name: readText(payload, 'customer_name', true),
      email: readText(payload, 'customer_email', true),
      phone: readText(payload, 'customer_phone', true)
    };
    if (!EMAIL.test(buyer.email)) throw new ShopError('Please enter a valid email address', { status: 400, code: 'email' });
    const priced = await PricingService.priceOrder({
      items: payload.items,
      couponCode: String(payload.coupon_code || '').trim(),
      address: payload,
      email: buyer.email,
      customerId
    });
    const { isPickup, coupon, totals, items } = priced;
    const address = {
      address_street: readText(payload, 'address_street', !isPickup) || 'Store pickup',
      address_country: readText(payload, 'address_country', true),
      address_city: readText(payload, 'address_city', !isPickup),
      address_postal_code: readText(payload, 'address_postal_code', !isPickup),
      address_house: readText(payload, 'address_house'),
      address_apartment: readText(payload, 'address_apartment'),
      address_region: readText(payload, 'address_region')
    };

    // The shopper must pay the amount they saw. Two cents allow for rounding in the browser.
    const shown = Number(payload.total_amount);
    if (!Number.isFinite(shown) || Math.abs(toCents(shown) - toCents(totals.total_amount)) > 2) {
      throw new ShopError(
        `The total of your order is now €${totals.total_amount.toFixed(2)}. Please check your order and try again.`,
        { code: 'price_changed', data: totals }
      );
    }
    if (method === 'worldline' && totals.total_amount <= 0) {
      throw new ShopError('There is nothing to pay online for this order. Please choose cash on delivery.', { status: 400, code: 'payment_method' });
    }

    const customer = customerId ? { id: customerId } : await OrdersService.ensureCustomer(buyer);
    const args = {
      p_order: {
        ...address,
        ...totals,
        prices_include_vat: true,
        request_id: requestId,
        customer_id: customer?.id || null,
        customer_name: buyer.name,
        customer_email: buyer.email,
        customer_phone: buyer.phone,
        coupon_id: coupon?.id || null,
        coupon_code: coupon?.code || null,
        delivery_notes: readText(payload, 'delivery_notes', false, MAX_NOTE),
        company_name: readText(payload, 'company_name'),
        vat_number: readText(payload, 'vat_number'),
        marketing_consent: payload.marketing_consent === true
      },
      p_items: items,
      p_payment_method: method
    };
    try {
      return await callDatabase('create_order', args);
    } catch (error) {
      if (requestId && /orders_request_id_idx/.test(error.message)) return OrdersService.findByRequest(requestId);
      throw error;
    }
  }

  /** One page of the order list in the admin. */
  static async listPage({ page, pageSize, search, status, cashOnly, isArchived = false }) {
    const { data, error } = await createAdminClient().rpc('admin_orders', {
      p_search: search || null, p_status: status || null, p_cash_only: cashOnly, p_limit: pageSize, p_offset: (page - 1) * pageSize,
      p_archived: isArchived
    });
    if (error) throw new Error(`Database error: ${error.message}`);
    return data;
  }

  static async countSince(moment) {
    const { count, error } = await createAdminClient().from('orders').select('id', { count: 'exact', head: true }).gt('created_at', moment);
    if (error) throw new Error(`Database error: ${error.message}`);
    return count || 0;
  }

  /** The pictures the shop shows now. A product that no longer exists has none. */
  static async withPictures(items) {
    const db = createAdminClient();
    const isMeal = (item) => item.product_type === 'special';
    const read = (table, own) => readByIds(own.map((item) => item.product_id), (ids) => db.from(table).select('id, image_url').in('id', ids));
    const [products, meals] = await Promise.all([
      read('products', items.filter((item) => !isMeal(item))),
      read('special_products', items.filter(isMeal))
    ]).catch(() => [[], []]); // An order is also worth showing without pictures.
    const pictures = (rows) => new Map(rows.map(({ id, image_url }) => [Number(id), image_url]));
    const [ofProducts, ofMeals] = [pictures(products), pictures(meals)];
    return items.map((item) => ({ ...item, image_url: (isMeal(item) ? ofMeals : ofProducts).get(Number(item.product_id)) ?? null }));
  }

  /** "withItems" adds what was bought, for the customer's own list. */
  static async listOrders(filters = {}) {
    const adminClient = createAdminClient();
    let query = adminClient.from('orders').select('*').order('created_at', { ascending: false });

    if (filters.status) query = query.eq('status', filters.status);
    if (filters.customer_id) query = query.eq('customer_id', filters.customer_id);
    if (filters.email) query = query.eq('customer_email', filters.email);
    if (filters.phone) query = query.eq('customer_phone', filters.phone);

    const { data, error } = await query;
    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    const orders = data || [];
    if (orders.length === 0) return orders;

    const orderIds = orders.map((o) => o.id);
    const [items, payments] = await Promise.all([
      readByIds(orderIds, (ids) =>
        adminClient.from('order_items')
          .select(filters.withItems ? 'id, order_id, product_id, product_type, product_name, quantity' : 'order_id, quantity')
          .in('order_id', ids)),
      readByIds(orderIds, (ids) =>
        adminClient.from('payments').select('order_id, status, method').in('order_id', ids).order('id', { ascending: true }))
    ]);

    const bought = new Map(orderIds.map((id) => [Number(id), []]));
    if (filters.withItems) {
      const shown = await OrdersService.withPictures([...items].sort((a, b) => a.id - b.id));
      shown.forEach(({ order_id, product_name, quantity, image_url }) => bought.get(Number(order_id)).push({ product_name, quantity, image_url }));
    }

    const countByOrder = {};
    items.forEach((item) => {
      countByOrder[item.order_id] = (countByOrder[item.order_id] || 0) + (item.quantity || 0);
    });

    const paymentStatusByOrder = {};
    const paymentMethodByOrder = {};
    payments.forEach((p) => {
      if (!paymentStatusByOrder[p.order_id]) {
        paymentStatusByOrder[p.order_id] = p.status;
      }
      if (!paymentMethodByOrder[p.order_id]) {
        paymentMethodByOrder[p.order_id] = p.method;
      }
    });

    return orders.map((o) => ({
      ...o,
      items_count: countByOrder[o.id] || 0,
      payment_status: paymentStatusByOrder[o.id] || null,
      payment_method: paymentMethodByOrder[o.id] || null,
      ...(filters.withItems && { items: bought.get(Number(o.id)) })
    }));
  }

  static async getOrderById(id) {
    const adminClient = createAdminClient();
    let order = null;

    const { data: byId, error: byIdError } = await adminClient
      .from('orders')
      .select('*')
      .eq('id', id)
      .single();

    if (byIdError) {
      if (byIdError.code !== 'PGRST116') {
        throw new Error(`Database error: ${byIdError.message}`);
      }
    }

    order = byId || null;

    if (!order) {
      const { data: byNumber, error: byNumberError } = await adminClient
        .from('orders')
        .select('*')
        .eq('order_number', id)
        .single();

      if (byNumberError) {
        if (byNumberError.code !== 'PGRST116') {
          throw new Error(`Database error: ${byNumberError.message}`);
        }
      }

      order = byNumber || null;
    }

    if (!order) throw new Error('Order not found');

    const [itemsResult, paymentsResult, statusHistoryResult] = await Promise.all([
      adminClient
        .from('order_items')
        .select('*')
        .eq('order_id', order.id)
        .order('id', { ascending: true }),
      adminClient
        .from('payments')
        .select('*')
        .eq('order_id', order.id)
        .order('id', { ascending: true }),
      adminClient
        .from('order_status_history')
        .select('*')
        .eq('order_id', order.id)
        .order('changed_at', { ascending: true })
    ]);
    const failed = [itemsResult, paymentsResult, statusHistoryResult].find((result) => result.error);
    if (failed) throw fromDatabase(failed.error);

    return {
      ...order,
      items: itemsResult?.data || [],
      payments: paymentsResult?.data || [],
      status_history: statusHistoryResult?.data || []
    };
  }

  /** A status chosen in the admin. The payment company and the clean-up use the database function directly. */
  static async updateOrderStatus(id, status, note = '') {
    const after = lower(status);
    if (!ORDER_STATUSES.includes(after)) {
      throw new ShopError('Unknown order status', { status: 400, code: 'status' });
    }
    const { order, payment } = await OrdersService.readState(id);
    const problem = after === lower(order.status) ? null : statusProblem(order, payment, after);
    if (problem) throw new ShopError(problem, { code: 'status_not_allowed' });
    return callDatabase('set_order_status', { p_order_id: id, p_status: String(status).trim(), p_note: String(note || '') });
  }

  static async readState(id) {
    const db = createAdminClient();
    const [orders, payments] = await Promise.all([
      db.from('orders').select('id, status, archived_at').eq('id', id).maybeSingle(),
      db.from('payments').select('status, method').eq('order_id', id).order('id', { ascending: true }).limit(1).maybeSingle()
    ]);
    const error = orders.error || payments.error;
    if (error) throw fromDatabase(error);
    if (!orders.data) throw new ShopError('Order not found', { status: 404, code: 'missing' });
    return { order: orders.data, payment: payments.data };
  }

  /** Puts a finished order away, or back in the list. Nothing of it is lost. */
  static async setArchived(id, isArchived, by) {
    const { order } = await OrdersService.readState(id);
    if (isArchived && !FINISHED.includes(lower(order.status))) {
      throw new ShopError('Only a delivered, cancelled or refunded order can be archived. Finish or cancel this order first.', { code: 'still_open' });
    }
    const { error } = await createAdminClient().from('orders')
      .update({ archived_at: isArchived ? new Date().toISOString() : null, archived_by: isArchived ? by : null }).eq('id', id);
    if (error) throw fromDatabase(error);
    return { id, archived: isArchived };
  }
}

module.exports = { OrdersService, callDatabase };
