const nodemailer = require('nodemailer');
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { EmailTexts } = require('./emailTexts');

// The shop owner always gets new orders and problems here, whatever the store settings say.
const OWNER_EMAIL = 'info@tulsigrocery.be';
const TIMEOUT_MS = 15 * 1000;

class EmailService extends EmailTexts {
  static async getSmtpSettings() {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('store_settings')
      .select('store_name, support_email, logo_url, phone, address, store_email, currency_code, vat_number, smtp_email, smtp_password, smtp_host, smtp_port, smtp_secure')
      .eq('id', 1)
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    const env = process.env;
    const toBool = (value) => {
      if (value === undefined || value === null) return false;
      const normalized = String(value).trim().toLowerCase();
      return normalized === 'true' || normalized === '1' || normalized === 'yes';
    };

    return {
      ...(data || {}),
      smtp_email: data?.smtp_email || env.SMTP_USER || env.SMTP_EMAIL || '',
      smtp_password: data?.smtp_password || env.SMTP_PASS || env.SMTP_PASSWORD || '',
      smtp_host: data?.smtp_host || env.SMTP_HOST || '',
      smtp_port: data?.smtp_port || env.SMTP_PORT || '',
      smtp_secure: data?.smtp_secure !== undefined && data?.smtp_secure !== null
        ? Boolean(data.smtp_secure)
        : toBool(env.SMTP_SECURE)
    };
  }

  static buildTransport(settings) {
    if (!settings) return null;
    const host = settings.smtp_host;
    const port = settings.smtp_port;
    const user = settings.smtp_email;
    const pass = settings.smtp_password;
    if (!host || !port || !user || !pass) return null;

    return nodemailer.createTransport({
      host,
      port: Number(port),
      secure: Boolean(settings.smtp_secure),
      auth: { user, pass },
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS
    });
  }

  static async sendSmtpTest({
    smtp_email,
    smtp_password,
    smtp_host,
    smtp_port,
    smtp_secure,
    to_email
  }) {
    const settings = await EmailService.getSmtpSettings();
    const changesServer =
      (smtp_host && smtp_host !== settings?.smtp_host) ||
      (smtp_email && smtp_email !== settings?.smtp_email);
    // Never send the saved password to a server it was not saved for.
    if (!smtp_password && changesServer) {
      return { skipped: true, reason: 'Enter the SMTP password to test a new server or email' };
    }
    const testSettings = {
      ...settings,
      smtp_email: smtp_email || settings?.smtp_email || '',
      smtp_password: smtp_password || settings?.smtp_password || '',
      smtp_host: smtp_host || settings?.smtp_host || '',
      smtp_port: smtp_port || settings?.smtp_port || '',
      smtp_secure: smtp_secure !== undefined && smtp_secure !== null
        ? Boolean(smtp_secure)
        : Boolean(settings?.smtp_secure)
    };
    const transport = EmailService.buildTransport(testSettings);
    if (!transport) {
      return { skipped: true, reason: 'SMTP not configured' };
    }

    await transport.verify();

    const fromName = testSettings?.store_name || 'Store';
    const fromEmail = testSettings?.smtp_email;
    const toEmail = to_email || testSettings?.support_email || fromEmail;
    if (!toEmail) {
      return { skipped: true, reason: 'Recipient email not configured' };
    }

    await transport.sendMail({
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: 'SMTP test email',
      html: `
        <div style="font-family: Arial, sans-serif; color: #111827;">
          <h2 style="margin:0 0 12px;">SMTP test successful</h2>
          <p style="margin:0 0 8px;">Your store SMTP configuration is working.</p>
          <p style="margin:0;">Sent at: ${new Date().toISOString()}</p>
        </div>
      `
    });

    return { sent: true, to: toEmail };
  }

  static async buildInvoicePdfBuffer({ order, items, payment, settings }) {
    const ReactModule = await import('react');
    const React = ReactModule.default || ReactModule;
    const renderer = await import('@react-pdf/renderer');
    const { renderToBuffer } = renderer;
    const { createInvoiceDocument } = require('../pdf/InvoiceDocument');
    return renderToBuffer(
      createInvoiceDocument({ React, renderer, order, items, payment, settings })
    );
  }

  static async sendOrderConfirmation({ order, items, payment, includeInvoicePdf = false }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = order?.customer_email;
    if (!toEmail) return { skipped: true, reason: 'Missing customer email' };

    const html = EmailService.buildOrderEmail({ order, items, payment, settings });
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `Order confirmation ${order.order_code || order.order_number}`,
      html
    };

    if (includeInvoicePdf) {
      const invoicePdf = await EmailService.buildInvoicePdfBuffer({ order, items, payment, settings });
      const invoiceNumber = order?.order_code || order?.order_number || order?.id || 'invoice';
      mail.attachments = [
        {
          filename: `invoice-${invoiceNumber}.pdf`,
          content: invoicePdf,
          contentType: 'application/pdf'
        }
      ];
    }

    await transport.sendMail(mail);

    return { sent: true };
  }

  static async sendOrderStatusUpdate({ order, status, note }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = order?.customer_email;
    if (!toEmail) return { skipped: true, reason: 'Missing customer email' };

    const html = EmailService.buildOrderStatusUpdateEmail({ order, status, note, settings });
    const subjectStatus = String(status || order?.status || 'Updated').trim();
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `Order status update ${subjectStatus}`,
      html
    };

    await transport.sendMail(mail);
    return { sent: true };
  }

  static async sendOrderCancellation({ order }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = order?.customer_email;
    if (!toEmail) return { skipped: true, reason: 'Missing customer email' };

    const html = EmailService.buildOrderCancellationEmail({ order, settings });
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `Order cancelled ${order.order_code || order.order_number}`,
      html
    };

    await transport.sendMail(mail);
    return { sent: true };
  }

  static async sendPaymentFailed({ order }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = order?.customer_email;
    if (!toEmail) return { skipped: true, reason: 'Missing customer email' };

    const html = EmailService.buildPaymentFailedEmail({ order, settings });
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `Payment not completed ${order.order_code || order.order_number}`,
      html
    };

    await transport.sendMail(mail);
    return { sent: true };
  }

  static async sendOrderRefund({ order, payment }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = order?.customer_email;
    if (!toEmail) return { skipped: true, reason: 'Missing customer email' };

    const html = EmailService.buildOrderRefundEmail({ order, payment, settings });
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `Refund processed ${order.order_code || order.order_number}`,
      html
    };

    await transport.sendMail(mail);
    return { sent: true };
  }

  static async sendOwnerNewOrderAlert({ order }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };

    const fromName = settings?.store_name || 'Store';
    const fromEmail = settings?.smtp_email;
    const toEmail = OWNER_EMAIL;

    const html = EmailService.buildOwnerNewOrderEmail({ order, settings });
    const mail = {
      from: { name: fromName, address: fromEmail },
      to: toEmail,
      subject: `New order received ${order.order_code || order.order_number || order.id}`,
      html
    };

    await transport.sendMail(mail);
    return { sent: true };
  }

  static async sendProblems(problems) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };
    await transport.sendMail({
      from: { name: settings.store_name || 'Store', address: settings.smtp_email },
      to: process.env.ALERT_EMAIL || OWNER_EMAIL,
      subject: `Shop alert: ${problems[0].title}`,
      html: EmailService.buildProblemsEmail({ problems })
    });
    return { sent: true };
  }

  static async sendWelcomeCode({ email, leaveUrl, ...text }) {
    const settings = await EmailService.getSmtpSettings();
    const transport = EmailService.buildTransport(settings);
    if (!transport) return { skipped: true, reason: 'SMTP not configured' };
    await transport.sendMail({
      from: { name: settings.store_name || 'Store', address: settings.smtp_email },
      to: email,
      subject: `Your ${text.offer.discount} welcome discount`,
      html: EmailService.buildWelcomeCodeEmail({ ...text, leaveUrl, settings }),
      ...(settings.support_email ? { replyTo: settings.support_email } : {})
    });
    return { sent: true };
  }

  static async sendGuestOrdersOtp({ email, code }) {
      const settings = await EmailService.getSmtpSettings();
      const transport = EmailService.buildTransport(settings);
      if (!transport) return { skipped: true, reason: 'SMTP not configured' };

      const fromName = settings?.store_name || 'Store';
      const fromEmail = settings?.smtp_email || settings?.support_email || settings?.store_email;
      const toEmail = email;
      if (!toEmail) return { skipped: true, reason: 'Missing email' };
      if (!fromEmail) return { skipped: true, reason: 'Sender email not configured' };

      const html = EmailService.buildGuestOrdersOtpEmail({ code, settings });
      const replyTo = settings?.support_email || settings?.smtp_email || undefined;
      const mail = {
        from: { name: fromName, address: fromEmail },
        to: toEmail,
        subject: 'Your verification code',
        html,
        ...(replyTo ? { replyTo } : {})
      };

      await transport.sendMail(mail);
      return { sent: true };
    }
}

module.exports = { EmailService };
