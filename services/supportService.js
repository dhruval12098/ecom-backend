const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readText } = require('../utils/readText');

class SupportService {
  static async getTickets({ status, userId, guestEmail } = {}) {
    const adminClient = createAdminClient();
    let query = adminClient.from('support_tickets').select('*');

    if (status) query = query.eq('status', status);
    if (userId) query = query.eq('user_id', userId);
    if (guestEmail) query = query.eq('guest_email', guestEmail);

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return data || [];
  }

  static async isTicketOwner(ticketId, userId) {
    const { data, error } = await createAdminClient()
      .from('support_tickets')
      .select('id, user_id')
      .eq('id', ticketId)
      .maybeSingle();
    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return Boolean(data?.user_id && userId && data.user_id === userId);
  }

  static async createTicket(payload) {
    if (!payload.message) {
      throw new Error('Message is required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('support_tickets')
      .insert({
        user_id: payload.user_id || null,
        user_name: readText(payload.user_name, 'The name', 200),
        user_email: readText(payload.user_email, 'The email address', 254),
        guest_email: readText(payload.guest_email, 'The email address', 254),
        guest_name: readText(payload.guest_name, 'The name', 200),
        subject: readText(payload.subject, 'The subject', 300),
        message: readText(payload.message, 'The message', 5000),
        status: payload.status || 'open',
        priority: payload.priority || 'normal',
        category: readText(payload.category, 'The category', 100)
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (payload.message) {
      await SupportService.createMessage({
        ticket_id: data.id,
        sender_role: payload.user_id ? 'user' : 'guest',
        message: payload.message
      });
    }

    return data;
  }

  static async updateTicketStatus(id, status) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('support_tickets')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    if (!data) {
      throw new Error('Ticket not found');
    }
    return data;
  }

  static async getMessages(ticketId) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('support_messages')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return data || [];
  }

  static async createMessage(payload) {
    if (!payload.ticket_id || !payload.message || !payload.sender_role) {
      throw new Error('ticket_id, sender_role and message are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('support_messages')
      .insert({
        ticket_id: payload.ticket_id,
        sender_role: payload.sender_role,
        message: readText(payload.message, 'The message', 5000)
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return data;
  }
}

module.exports = { SupportService };
