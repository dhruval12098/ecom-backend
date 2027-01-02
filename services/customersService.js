const { createAdminClient } = require('../supabase/config/supabaseClient');
const { escapeLike } = require('../utils/escapeLike');

const isDuplicate = (error) =>
  error?.code === '23505' || String(error?.message || '').toLowerCase().includes('duplicate');

class CustomersService {
  static async listCustomers() {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('customers')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return data || [];
  }

  static async getCustomerById(id) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('customers')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return data;
  }

  static async getCustomerByAuthUserId(authUserId) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('customers')
      .select('*')
      .eq('auth_user_id', authUserId)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Database error: ${error.message}`);
    }
    return data || null;
  }

  // A logged-in customer saving their own profile. Identity comes from the login token, never the body.
  static async saveOwnProfile(user, payload) {
    const adminClient = createAdminClient();
    let existing = await CustomersService.getCustomerByAuthUserId(user.id);

    if (!existing && user.email) {
      const { data, error } = await adminClient
        .from('customers')
        .select('*')
        .ilike('email', escapeLike(user.email))
        .order('id', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (error) {
        throw new Error(`Database error: ${error.message}`);
      }
      existing = data || null;
    }

    const requestedEmail = String(payload.email || '').trim().toLowerCase();
    const knownEmails = [user.email, existing?.email].filter(Boolean).map((email) => email.toLowerCase());
    if (requestedEmail && knownEmails.length && !knownEmails.includes(requestedEmail)) {
      throw new Error('Your email is your login and cannot be changed here. Please contact support');
    }

    const phone = payload.phone || existing?.phone || user.metadata.phone || user.phone || null;
    const lastAuthMethod = payload.last_auth_method || existing?.last_auth_method || null;

    if (existing) {
      const { data, error } = await adminClient
        .from('customers')
        .update({
          auth_user_id: user.id,
          full_name: payload.full_name || payload.name || existing.full_name,
          email: user.email || existing.email,
          phone,
          last_auth_method: lastAuthMethod
        })
        .eq('id', existing.id)
        .select()
        .single();
      if (error) {
        throw new Error(isDuplicate(error) ? 'This phone number is already used' : `Database error: ${error.message}`);
      }
      return data;
    }

    return CustomersService.insertCustomer({
      auth_user_id: user.id,
      full_name: user.metadata.full_name || payload.full_name || payload.name || null,
      email: user.email,
      phone,
      last_auth_method: lastAuthMethod
    });
  }

  /** Everything the shop keeps about this customer, for the customer. */
  static async exportOwnData(customer) {
    const db = createAdminClient();
    const rows = async (query) => {
      const { data, error } = await query;
      if (error) throw new Error(`Database error: ${error.message}`);
      return data || [];
    };
    const email = String(customer.email || '').toLowerCase();
    const [addresses, orders, reviews, tickets, newsletter, codes] = await Promise.all([
      rows(db.from('customer_addresses').select('*').eq('customer_id', customer.id)),
      rows(db.from('orders').select('*').eq('customer_id', customer.id).order('id', { ascending: true })),
      rows(db.from('product_reviews').select('*').eq('customer_id', customer.id)),
      customer.auth_user_id
        ? rows(db.from('support_tickets').select('*').eq('user_id', customer.auth_user_id))
        : [],
      rows(db.from('newsletter_subscribers').select('email, source, created_at').eq('email', email)),
      rows(db.from('coupon_codes').select('code, expires_at, created_at').eq('email', email))
    ]);
    const [items, messages] = await Promise.all([
      orders.length ? rows(db.from('order_items').select('*').in('order_id', orders.map(({ id }) => id))) : [],
      tickets.length ? rows(db.from('support_messages').select('*').in('ticket_id', tickets.map(({ id }) => id))) : []
    ]);
    return {
      profile: customer,
      addresses,
      orders: orders.map((order) => ({ ...order, items: items.filter((item) => item.order_id === order.id) })),
      reviews,
      newsletter,
      welcome_codes: codes,
      support: tickets.map((ticket) => ({ ...ticket, messages: messages.filter((message) => message.ticket_id === ticket.id) }))
    };
  }

  /** Deletes the account. Orders stay for the bookkeeping, without a link to an account. */
  static async deleteOwnAccount(user, customer) {
    const db = createAdminClient();
    if (customer) {
      const { error } = await db.rpc('forget_customer', { p_customer_id: customer.id });
      if (error) throw new Error(`Database error: ${error.message}`);
    }
    const { error } = await db.auth.admin.deleteUser(user.id);
    if (error && error.status !== 404) throw new Error(`Could not delete the login: ${error.message}`);
  }

  // A shared phone number must not stop someone from ordering or signing up.
  static async insertCustomer(row) {
    const adminClient = createAdminClient();
    let result = await adminClient.from('customers').insert(row).select().single();
    if (result.error && isDuplicate(result.error) && row.phone) {
      result = await adminClient.from('customers').insert({ ...row, phone: null }).select().single();
    }
    if (result.error) {
      throw new Error(`Database error: ${result.error.message}`);
    }
    return result.data;
  }

  static async upsertCustomer(payload) {
    const adminClient = createAdminClient();

    const authUserId = payload.auth_user_id || null;
    const email = payload.email || null;
    const phone = payload.phone || null;
    const fullName = payload.full_name || payload.name || null;
    const lastAuthMethod = payload.last_auth_method || null;

    if (!authUserId && !email && !phone) {
      throw new Error('auth_user_id, email, or phone is required');
    }

    let existing = null;
    if (authUserId) {
      const { data, error } = await adminClient
        .from('customers')
        .select('*')
        .eq('auth_user_id', authUserId)
        .maybeSingle();
      if (error && error.code !== 'PGRST116') {
        throw new Error(`Database error: ${error.message}`);
      }
      existing = data || null;
    }

    if (!existing && (email || phone)) {
      let query = adminClient.from('customers').select('*');
      if (email && phone) {
        query = query.or(`email.eq.${email},phone.eq.${phone}`);
      } else if (email) {
        query = query.eq('email', email);
      } else {
        query = query.eq('phone', phone);
      }
      const { data, error } = await query.maybeSingle();
      if (error && error.code !== 'PGRST116') {
        throw new Error(`Database error: ${error.message}`);
      }
      existing = data || null;
    }

    if (existing) {
      const { data, error } = await adminClient
        .from('customers')
        .update({
          auth_user_id: authUserId || existing.auth_user_id,
          full_name: fullName || existing.full_name,
          email: email || existing.email,
          phone: phone || existing.phone,
          last_auth_method: lastAuthMethod || existing.last_auth_method || null
        })
        .eq('id', existing.id)
        .select()
        .single();

      if (error) {
        throw new Error(`Database error: ${error.message}`);
      }
      return data;
    }

    const { data, error } = await adminClient
      .from('customers')
      .insert({
        auth_user_id: authUserId,
        full_name: fullName,
        email,
        phone,
        last_auth_method: lastAuthMethod
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data;
  }
}

module.exports = { CustomersService };
