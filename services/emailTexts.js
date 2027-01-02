const { escapeHtml } = require('../utils/escapeHtml');
const { vatOfOrder } = require('../utils/vat');

/** What every mail and the invoice look like. Sending them is done in emailService.js. */
class EmailTexts {
  static formatCurrency(amount, currency = 'USD') {
    if (amount === null || amount === undefined) return '';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD'
    }).format(Number(amount));
  }

  static amountRow(label, amount, currency) {
    return `<tr>
      <td style="padding:8px 0; font-size:14px; color:#6b7280;">${label}</td>
      <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">${EmailTexts.formatCurrency(amount, currency)}</td>
    </tr>`;
  }

  /** The VAT that is already inside the total, for each rate. */
  static vatRows(order, items, currency) {
    return vatOfOrder(order, items)
      .map(({ rate, vat, net }) => EmailTexts.amountRow(`Including ${rate}% VAT (on ${EmailTexts.formatCurrency(net, currency)})`, vat, currency)).join('');
  }

  static formatDate(dateValue) {
    if (!dateValue) return '';
    const date = new Date(dateValue);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: '2-digit' });
  }

  static buildInvoiceHtml({ order, items, payment, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const currency = settings?.currency_code || 'USD';
    const storeAddress = settings?.address || '';
    const storePhone = settings?.phone || '';
    const storeVat = settings?.vat_number || '';
    const invoiceNumber = order?.order_code || order?.order_number || order?.id || '';
    const invoiceDate = EmailTexts.formatDate(order?.created_at) || EmailTexts.formatDate(new Date());
    const paymentStatus = payment?.status || order?.payment_status || 'Pending';
    const paymentMethod = payment?.method || payment?.payment_method || order?.payment_method || 'Not set';
    const customerName = order?.customer_name || 'Customer';
    const customerEmail = order?.customer_email || '';
    const customerPhone = order?.customer_phone || '';
    const addressLines = [
      order?.address_street,
      order?.address_house,
      order?.address_apartment,
      order?.address_city,
      order?.address_postal_code,
      order?.address_country
    ].filter(Boolean);

    const itemRows = (items || [])
      .map((item) => `
        <tr>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; color:#374151;">${item.product_name || ''}</td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; color:#6b7280;">${item.variant_name || '-'}</td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; text-align:center; color:#374151;">${item.quantity || 0}</td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; text-align:right; color:#374151;">${EmailTexts.formatCurrency(item.unit_price, currency)}</td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; text-align:right; color:#111827; font-weight:600;">${EmailTexts.formatCurrency(item.total_price, currency)}</td>
        </tr>
      `)
      .join('');

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Invoice ${invoiceNumber}</title>
        </head>
        <body style="margin:0; padding:0; background:#ffffff; color:#111827; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="max-width:210mm; margin:0 auto; background:#ffffff;">
            
            <!-- Header -->
            <tr>
              <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align:middle; width:60%;">
                      ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:40px; object-fit:contain;" />` : `<div style="font-size:24px; font-weight:700; color:#111827;">${storeName}</div>`}
                      <div style="margin-top:8px; font-size:13px; color:#6b7280;">${storeAddress || ''}</div>
                      ${storePhone ? `<div style="font-size:13px; color:#6b7280;">${storePhone}</div>` : ''}
                      ${supportEmail ? `<div style="font-size:13px; color:#6b7280;">${supportEmail}</div>` : ''}
                      ${storeVat ? `<div style="font-size:13px; color:#6b7280;">VAT: ${storeVat}</div>` : ''}
                    </td>
                    <td style="text-align:right; vertical-align:middle; width:40%;">
                      <div style="font-size:14px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280; margin-bottom:4px;">Invoice</div>
                      <div style="font-size:24px; font-weight:700; color:#111827;">#${invoiceNumber}</div>
                      <div style="margin-top:8px; font-size:13px; color:#6b7280;">Date: ${invoiceDate}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Bill To & Details -->
            <tr>
              <td style="padding:32px 40px;">
                <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:32px;">
                  <tr>
                    <td style="vertical-align:top; width:50%; padding-right:24px;">
                      <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:12px;">Bill To</div>
                      <div style="font-size:16px; font-weight:600; color:#111827; margin-bottom:8px;">${customerName}</div>
                      ${[order?.company_name, order?.vat_number && `VAT ${order.vat_number}`].filter(Boolean).map((line) => `<div style="font-size:14px; color:#374151; margin-bottom:4px;">${line}</div>`).join('')}
                      ${customerEmail ? `<div style="font-size:14px; color:#374151; margin-bottom:4px;">${customerEmail}</div>` : ''}
                      ${customerPhone ? `<div style="font-size:14px; color:#374151; margin-bottom:4px;">${customerPhone}</div>` : ''}
                      ${addressLines.length ? `<div style="font-size:14px; color:#6b7280; margin-top:8px; line-height:1.6;">${addressLines.join('<br>')}</div>` : ''}
                    </td>
                    <td style="vertical-align:top; width:50%; padding-left:24px;">
                      <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:12px;">Invoice Details</div>
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="padding:6px 0; font-size:14px; color:#6b7280;">Payment Status</td>
                          <td style="padding:6px 0; text-align:right; font-size:14px; font-weight:600; color:#111827;">${paymentStatus}</td>
                        </tr>
                        <tr>
                          <td style="padding:6px 0; font-size:14px; color:#6b7280;">Payment Method</td>
                          <td style="padding:6px 0; text-align:right; font-size:14px; font-weight:600; color:#111827;">${paymentMethod}</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <!-- Items Table -->
                <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-bottom:24px;">
                  <thead>
                    <tr style="border-bottom:2px solid #111827;">
                      <th align="left" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Description</th>
                      <th align="left" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Variant</th>
                      <th align="center" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Qty</th>
                      <th align="right" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Unit Price</th>
                      <th align="right" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemRows || `<tr><td colspan="5" style="padding:24px; text-align:center; color:#9ca3af;">No items</td></tr>`}
                  </tbody>
                </table>

                <!-- Summary -->
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:60%;"></td>
                    <td style="width:40%;">
                      <table width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #e5e7eb; padding-top:16px;">
                        <tr>
                          <td style="padding:8px 0; font-size:14px; color:#6b7280;">Subtotal</td>
                          <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">${EmailTexts.formatCurrency(order.subtotal, currency)}</td>
                        </tr>
                        <tr>
                          <td style="padding:8px 0; font-size:14px; color:#6b7280;">Shipping</td>
                          <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">${EmailTexts.formatCurrency(order.shipping_fee, currency)}</td>
                        </tr>
                        ${order.prices_include_vat ? '' : EmailTexts.amountRow('Tax', order.tax_amount, currency)}
                        ${order.discount_amount ? `
                        <tr>
                          <td style="padding:8px 0; font-size:14px; color:#6b7280;">Discount</td>
                          <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">-${EmailTexts.formatCurrency(order.discount_amount, currency)}</td>
                        </tr>
                        ` : ''}
                        <tr style="border-top:2px solid #111827;">
                          <td style="padding:12px 0 0; font-size:16px; font-weight:700; color:#111827;">Total Due</td>
                          <td style="padding:12px 0 0; text-align:right; font-size:20px; font-weight:700; color:#111827;">${EmailTexts.formatCurrency(order.total_amount, currency)}</td>
                        </tr>
                        ${EmailTexts.vatRows(order, items, currency)}
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="padding:24px 40px; border-top:2px solid #e5e7eb; background:#f9fafb;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align:top; width:50%;">
                      <div style="font-size:13px; font-weight:600; color:#111827; margin-bottom:8px;">${storeName}</div>
                      ${storeAddress ? `<div style="font-size:12px; color:#6b7280; margin-bottom:4px;">${storeAddress}</div>` : ''}
                      ${storePhone ? `<div style="font-size:12px; color:#6b7280; margin-bottom:4px;">Tel: ${storePhone}</div>` : ''}
                      ${supportEmail ? `<div style="font-size:12px; color:#6b7280;">Email: ${supportEmail}</div>` : ''}
                    </td>
                    <td style="text-align:right; vertical-align:top; width:50%;">
                      <div style="font-size:12px; color:#9ca3af; font-style:italic;">Thank you for your business</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildOrderEmail({ order, items, payment, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const currency = settings?.currency_code || 'USD';
    const storeAddress = settings?.address || '';
    const storePhone = settings?.phone || '';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const orderDate = EmailTexts.formatDate(order?.created_at);
    const paymentStatus = payment?.status || order?.payment_status || 'Pending';
    const paymentMethod = payment?.method || payment?.payment_method || order?.payment_method || 'Not set';
    const customerName = order?.customer_name || 'Customer';
    
    const itemRows = (items || [])
      .map((item) => `
        <tr>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb;">
            <div style="font-weight:600; color:#111827;">${item.product_name || ''}</div>
            <div style="font-size:13px; color:#6b7280; margin-top:2px;">${item.variant_name || '-'}</div>
          </td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; text-align:center; font-weight:600; color:#374151;">${item.quantity || 0}</td>
          <td style="padding:12px 16px; border-bottom:1px solid #e5e7eb; text-align:right; font-weight:600; color:#111827;">${EmailTexts.formatCurrency(item.total_price, currency)}</td>
        </tr>
      `)
      .join('');

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  
                  <!-- Header -->
                  <tr>
                    <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Order Confirmation</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <!-- Content -->
                  <tr>
                    <td style="padding:32px 40px;">
                      <h2 style="margin:0 0 8px; font-size:24px; font-weight:700; color:#111827;">Thank you for your order!</h2>
                      <p style="margin:0 0 24px; font-size:14px; color:#6b7280;">Hi ${customerName}, we've received your order and will process it shortly.</p>

                      <!-- Order Info -->
                      <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px; background:#f9fafb; border:1px solid #e5e7eb;">
                        <tr>
                          <td style="padding:16px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="width:50%; vertical-align:top;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Number</div>
                                  <div style="font-size:18px; font-weight:700; color:#111827;">#${orderNumber}</div>
                                </td>
                                <td style="width:50%; vertical-align:top; text-align:right;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Date</div>
                                  <div style="font-size:14px; font-weight:600; color:#111827;">${orderDate || 'N/A'}</div>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      <!-- Payment Info -->
                      <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
                        <tr>
                          <td style="padding:12px 0; border-bottom:1px solid #e5e7eb;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="font-size:14px; color:#6b7280;">Payment Method</td>
                                <td style="text-align:right; font-size:14px; font-weight:600; color:#111827;">${paymentMethod}</td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:12px 0;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="font-size:14px; color:#6b7280;">Payment Status</td>
                                <td style="text-align:right; font-size:14px; font-weight:600; color:#111827;">${paymentStatus}</td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      <!-- Items Table -->
                      <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:12px;">Order Items</div>
                      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; border:1px solid #e5e7eb; margin-bottom:24px;">
                        <thead>
                          <tr style="background:#f9fafb; border-bottom:2px solid #e5e7eb;">
                            <th align="left" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Item</th>
                            <th align="center" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Qty</th>
                            <th align="right" style="padding:12px 16px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; color:#111827;">Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${itemRows || `<tr><td colspan="3" style="padding:24px; text-align:center; color:#9ca3af;">No items</td></tr>`}
                        </tbody>
                      </table>

                      <!-- Summary -->
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="width:55%;"></td>
                          <td style="width:45%;">
                            <table width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #e5e7eb; padding-top:12px;">
                              <tr>
                                <td style="padding:8px 0; font-size:14px; color:#6b7280;">Subtotal</td>
                                <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">${EmailTexts.formatCurrency(order.subtotal, currency)}</td>
                              </tr>
                              <tr>
                                <td style="padding:8px 0; font-size:14px; color:#6b7280;">Shipping</td>
                                <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">${EmailTexts.formatCurrency(order.shipping_fee, currency)}</td>
                              </tr>
                              ${order.prices_include_vat ? '' : EmailTexts.amountRow('Tax', order.tax_amount, currency)}
                              ${order.discount_amount ? `
                              <tr>
                                <td style="padding:8px 0; font-size:14px; color:#6b7280;">Discount</td>
                                <td style="padding:8px 0; text-align:right; font-size:14px; color:#111827;">-${EmailTexts.formatCurrency(order.discount_amount, currency)}</td>
                              </tr>
                              ` : ''}
                              <tr style="border-top:2px solid #111827;">
                                <td style="padding:12px 0 0; font-size:16px; font-weight:700; color:#111827;">Total</td>
                                <td style="padding:12px 0 0; text-align:right; font-size:18px; font-weight:700; color:#111827;">${EmailTexts.formatCurrency(order.total_amount, currency)}</td>
                              </tr>
                        ${EmailTexts.vatRows(order, items, currency)}
                            </table>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <!-- Footer -->
                  <tr>
                    <td style="padding:24px 40px; border-top:2px solid #e5e7eb; background:#f9fafb;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:top; width:50%;">
                            <div style="font-size:13px; font-weight:600; color:#111827; margin-bottom:8px;">${storeName}</div>
                            ${storeAddress ? `<div style="font-size:12px; color:#6b7280; margin-bottom:4px;">${storeAddress}</div>` : ''}
                            ${storePhone ? `<div style="font-size:12px; color:#6b7280; margin-bottom:4px;">Tel: ${storePhone}</div>` : ''}
                            ${supportEmail ? `<div style="font-size:12px; color:#6b7280;">Email: ${supportEmail}</div>` : ''}
                          </td>
                          <td style="text-align:right; vertical-align:top; width:50%;">
                            <div style="font-size:12px; color:#9ca3af; font-style:italic;">Thank you for your business</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildOrderCancellationEmail({ order, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const customerName = order?.customer_name || 'Customer';

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  
                  <tr>
                    <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Order Cancelled</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding:32px 40px;">
                      <h2 style="margin:0 0 8px; font-size:24px; font-weight:700; color:#111827;">Your order was cancelled</h2>
                      <p style="margin:0 0 20px; font-size:14px; color:#6b7280;">Hi ${customerName}, your order has been cancelled. If you have questions, please contact us.</p>

                      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; border:1px solid #e5e7eb;">
                        <tr>
                          <td style="padding:16px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="width:50%; vertical-align:top;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Number</div>
                                  <div style="font-size:18px; font-weight:700; color:#111827;">#${orderNumber}</div>
                                </td>
                                <td style="width:50%; vertical-align:top; text-align:right;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Status</div>
                                  <div style="font-size:14px; font-weight:600; color:#111827;">Cancelled</div>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildPaymentFailedEmail({ order, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const customerName = order?.customer_name || 'Customer';

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  <tr>
                    <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Payment Not Completed</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:32px 40px;">
                      <h2 style="margin:0 0 8px; font-size:24px; font-weight:700; color:#111827;">Your payment was not completed</h2>
                      <p style="margin:0 0 20px; font-size:14px; color:#6b7280;">Hi ${customerName}, your order is saved, but the payment attempt did not complete. You can retry the payment or choose another method.</p>

                      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; border:1px solid #e5e7eb;">
                        <tr>
                          <td style="padding:16px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="width:50%; vertical-align:top;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Number</div>
                                  <div style="font-size:18px; font-weight:700; color:#111827;">#${orderNumber}</div>
                                </td>
                                <td style="width:50%; vertical-align:top; text-align:right;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Status</div>
                                  <div style="font-size:14px; font-weight:600; color:#111827;">Payment Not Completed</div>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildOrderRefundEmail({ order, payment, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const currency = settings?.currency_code || 'USD';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const customerName = order?.customer_name || 'Customer';
    const amount = payment?.amount || order?.total_amount || 0;

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  <tr>
                    <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Refund Processed</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:32px 40px;">
                      <h2 style="margin:0 0 8px; font-size:24px; font-weight:700; color:#111827;">Your refund is processed</h2>
                      <p style="margin:0 0 20px; font-size:14px; color:#6b7280;">Hi ${customerName}, your refund has been processed. Funds may take a few days to appear depending on your bank.</p>

                      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; border:1px solid #e5e7eb;">
                        <tr>
                          <td style="padding:16px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="width:50%; vertical-align:top;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Number</div>
                                  <div style="font-size:18px; font-weight:700; color:#111827;">#${orderNumber}</div>
                                </td>
                                <td style="width:50%; vertical-align:top; text-align:right;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Refund Amount</div>
                                  <div style="font-size:16px; font-weight:700; color:#111827;">${EmailTexts.formatCurrency(amount, currency)}</div>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildOrderStatusUpdateEmail({ order, status, note, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const customerName = order?.customer_name || 'Customer';
    const safeStatus = String(status || order?.status || '').trim() || 'Updated';
    const isPendingStatus = safeStatus.toLowerCase() === 'pending';
    const introLine = isPendingStatus
      ? `Hi ${customerName}, your order has received, currently in pending status.`
      : `Hi ${customerName}, we have an update for your order.`;
    const noteLine = note ? `<p style="margin:10px 0 0; font-size:13px; color:#6b7280;">${note}</p>` : '';

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  <tr>
                    <td style="padding:32px 40px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Order Update</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                    <tr>
                      <td style="padding:32px 40px;">
                        <h2 style="margin:0 0 8px; font-size:22px; font-weight:700; color:#111827;">Your order status has been updated</h2>
                        <p style="margin:0 0 18px; font-size:14px; color:#6b7280;">${introLine}</p>
                      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; border:1px solid #e5e7eb;">
                        <tr>
                          <td style="padding:16px 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="width:50%; vertical-align:top;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">Order Number</div>
                                  <div style="font-size:18px; font-weight:700; color:#111827;">#${orderNumber}</div>
                                </td>
                                <td style="width:50%; vertical-align:top; text-align:right;">
                                  <div style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.1em; color:#6b7280; margin-bottom:4px;">New Status</div>
                                  <div style="font-size:14px; font-weight:600; color:#111827;">${safeStatus}</div>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>
                      ${noteLine}
                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildOwnerNewOrderEmail({ order, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const customerName = order?.customer_name || 'Customer';
    const orderNumber = order?.order_code || order?.order_number || order?.id || '';
    const placedAt = order?.created_at ? new Date(order.created_at).toLocaleString() : '';
    const amount = Number(order?.total_amount || 0).toFixed(2);

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  <tr>
                    <td style="padding:28px 36px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">New Order Alert</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:32px 36px;">
                      <h2 style="margin:0 0 10px; font-size:22px; font-weight:700; color:#111827;">You received a new order</h2>
                      <p style="margin:0 0 20px; font-size:14px; color:#6b7280;">A new order has just been placed in your store.</p>
                      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb; border-radius:8px;">
                        <tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Order:</strong> ${orderNumber}</td></tr>
                        <tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Customer:</strong> ${customerName}</td></tr>
                        <tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Total:</strong> ${amount}</td></tr>
                        <tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Placed at:</strong> ${placedAt || '-'}</td></tr>
                        ${order?.delivery_notes ? `<tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Delivery instructions:</strong> ${order.delivery_notes}</td></tr>` : ''}
                        ${order?.company_name ? `<tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>Company:</strong> ${order.company_name}</td></tr>` : ''}
                        ${order?.vat_number ? `<tr><td style="padding:12px 14px; font-size:14px; color:#111827;"><strong>VAT number:</strong> ${order.vat_number}</td></tr>` : ''}
                      </table>
                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }

  static buildProblemsEmail({ problems }) {
    const rows = problems.map(({ title, details, times, last_at: last }) =>
      `<li style="margin-bottom:12px;"><strong>${title}</strong><br>${details || ''}<br>
        <small>${times} time(s), last on ${new Date(last).toLocaleString('en-GB', { timeZone: 'Europe/Brussels' })}</small></li>`);
    return `<div style="font-family: Arial, sans-serif; color: #111827;">
      <h2>The shop needs attention</h2>
      <ul>${rows.join('')}</ul>
      <p>You also see this list in the admin, under Activity Logs.</p>
    </div>`;
  }

  static buildWelcomeCodeEmail({ code, offer, expiresAt, shopUrl, leaveUrl, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const until = new Date(expiresAt).toLocaleDateString('en-GB', { timeZone: 'Europe/Brussels', day: 'numeric', month: 'long', year: 'numeric' });
    const conditions = [offer.is_first_order && 'For your first order', `Use it until ${until}`, ...offer.conditions.filter((text) => !text.startsWith('Valid for')), 'Only with this email address'].filter(Boolean);
    return `<!doctype html>
      <html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
        <body style="margin:0; padding:24px 12px; background:#f9fafb; font-family:Arial, sans-serif; color:#111827;">
          <div style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid #e5e7eb; padding:32px;">
            ${settings?.logo_url ? `<img src="${settings.logo_url}" alt="${storeName}" style="height:36px;" />` : `<strong style="font-size:20px;">${storeName}</strong>`}
            <h2 style="margin:24px 0 8px;">Welcome! Here is your ${offer.discount} discount</h2>
            <p style="margin:0 0 20px; color:#4b5563;">Type this code at the checkout, under “Coupon code”.</p>
            <div style="border:1px dashed #266000; border-radius:8px; padding:16px; text-align:center; font-size:24px; font-weight:700; letter-spacing:2px;">${code}</div>
            <ul style="margin:20px 0; padding-left:20px; color:#4b5563; font-size:14px; line-height:1.7;">${conditions.map((text) => `<li>${text}</li>`).join('')}</ul>
            <p style="margin:0;"><a href="${shopUrl}" style="display:inline-block; background:#266000; color:#ffffff; padding:12px 24px; border-radius:8px; text-decoration:none; font-weight:700;">Go to the shop</a></p>
            ${leaveUrl ? `<p style="margin:28px 0 0; font-size:12px; color:#6b7280;">You get this email because you joined our newsletter. <a href="${leaveUrl}" style="color:#6b7280;">No more emails</a></p>` : ''}
          </div>
        </body>
      </html>`;
  }

  static buildGuestOrdersOtpEmail({ code, settings }) {
    const storeName = settings?.store_name || 'Your Store';
    const supportEmail = settings?.support_email || settings?.smtp_email || '';
    const logoUrl = settings?.logo_url || '';
    const otp = String(code || '').trim();

    return `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
        </head>
        <body style="margin:0; padding:0; background:#f9fafb; font-family:-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb; padding:32px 0;">
            <tr>
              <td align="center">
                <table width="640" cellpadding="0" cellspacing="0" style="background:#ffffff; border:1px solid #e5e7eb;">
                  <tr>
                    <td style="padding:28px 36px; border-bottom:2px solid #111827;">
                      <table width="100%" cellpadding="0" cellspacing="0">
                        <tr>
                          <td style="vertical-align:middle;">
                            ${logoUrl ? `<img src="${logoUrl}" alt="${storeName}" style="height:36px; object-fit:contain;" />` : `<div style="font-size:20px; font-weight:700; color:#111827;">${storeName}</div>`}
                          </td>
                          <td style="text-align:right; vertical-align:middle;">
                            <div style="font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:#6b7280;">Order Lookup</div>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                  <tr>
                    <td style="padding:32px 36px;">
                      <h2 style="margin:0 0 10px; font-size:22px; font-weight:700; color:#111827;">Your verification code</h2>
                      <p style="margin:0 0 20px; font-size:14px; color:#6b7280;">Use this code to view your guest orders. This code will expire soon.</p>

                      <div style="border:1px dashed #111827; border-radius:8px; padding:16px; text-align:center; font-size:28px; font-weight:700; letter-spacing:6px; color:#111827;">
                        ${otp || '------'}
                      </div>

                      ${supportEmail ? `<p style="margin:20px 0 0; font-size:13px; color:#6b7280;">Support: ${supportEmail}</p>` : ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;
  }
}

// Names, notes and addresses come from customers, so they must never act as HTML in an email.
for (const name of Object.getOwnPropertyNames(EmailTexts).filter((item) => /^build\w+(Html|Email)$/.test(item))) {
  const build = EmailTexts[name];
  EmailTexts[name] = (input) => build(escapeHtml(input));
}

module.exports = { EmailTexts };
