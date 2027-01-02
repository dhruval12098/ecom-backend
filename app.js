const dotenv = require('dotenv');
dotenv.config({ path: '.env.local' });
dotenv.config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { createAdminClient } = require('./supabase/config/supabaseClient');
const { accessControl } = require('./middleware/access');
const { replies } = require('./middleware/replies');
const { rateLimit } = require('./middleware/rateLimit');
const { catalogCache } = require('./middleware/catalogCache');

const app = express();

// Middleware
app.disable('x-powered-by');

// ALLOWED_ORIGINS: the addresses of the shop and the admin, separated by commas.
const origins = String(process.env.ALLOWED_ORIGINS || '').split(',').map((origin) => origin.trim().replace(/\/+$/, '')).filter(Boolean);
if (!origins.length && process.env.VERCEL) console.warn('ALLOWED_ORIGINS is not set, so any website may call this backend.');
app.use(cors({ origin: origins.length ? origins : true, maxAge: 86400 }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
  });
  next();
});
app.use(express.json({
  verify: (req, res, buf) => {
    if (buf && buf.length) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true }));

// Serve static files from public directory if needed
app.use('/public', express.static(path.join(__dirname, 'public')));

app.use(replies);

// Every API route is closed unless middleware/accessPolicy.js opens it.
app.use(accessControl);
app.use(rateLimit);
app.use(catalogCache);

// API Routes
app.use('/api/menu', require('./api/routes/menu/route'));
app.use('/api/hero-slides', require('./api/routes/hero-slides/route'));
app.use('/api/about-story', require('./api/routes/about-story/route'));
app.use('/api/deleted-products', require('./api/routes/deleted-products/route'));
app.use('/api/founders', require('./api/routes/founders/route'));
app.use('/api/leadership', require('./api/routes/leadership/route'));
app.use('/api/contact', require('./api/routes/contact/route'));
app.use('/api/trends', require('./api/routes/trends/route'));
app.use('/api/categories', require('./api/routes/categories/route'));
app.use('/api/subcategories', require('./api/routes/subcategories/route'));
app.use('/api/special-categories', require('./api/routes/special-categories/route'));
app.use('/api/special-subcategories', require('./api/routes/special-subcategories/route'));
app.use('/api/special-products', require('./api/routes/special-products/route'));
app.use('/api/special-category-labels', require('./api/routes/special-category-labels/route'));
app.use('/api/products', require('./api/routes/products/route'));
app.use('/api/product-images', require('./api/routes/product-images/route'));
app.use('/api/inventory', require('./api/routes/inventory/route'));
app.use('/api/scheduled-pricing', require('./api/routes/scheduled-pricing/route'));
app.use('/api/vat-rates', require('./api/routes/vat-rates/route'));
app.use('/api/coupons', require('./api/routes/coupons/route'));
app.use('/api/storage', require('./api/routes/storage/route'));
app.use('/api/orders', require('./api/routes/orders/route'));
app.use('/api/guest-orders', require('./api/routes/guest-orders/route'));
app.use('/api/reports', require('./api/routes/reports/route'));
app.use('/api/customers', require('./api/routes/customers/route'));
app.use('/api/payments', require('./api/routes/payments/route'));
app.use('/api/shipping-rates', require('./api/routes/shipping-rates/route'));
app.use('/api/delivery-zones', require('./api/routes/delivery-zones/route'));
app.use('/api/customer-addresses', require('./api/routes/customer-addresses/route'));
app.use('/api/product-reviews', require('./api/routes/product-reviews/route'));
app.use('/api/homepage-sections', require('./api/routes/homepage-sections/route'));
app.use('/api/homepage-section-defs', require('./api/routes/homepage-section-defs/route'));
app.use('/api/faqs', require('./api/routes/faqs/route'));
app.use('/api/support', require('./api/routes/support/route'));
app.use('/api/deals', require('./api/routes/deals/route'));
app.use('/api/newsletter', require('./api/routes/newsletter/route'));
app.use('/api/welcome-offer', require('./api/routes/welcome-offer/route'));
app.use('/api/settings', require('./api/routes/settings/route'));
app.use('/api/announcement-bar', require('./api/routes/announcement-bar/route'));
app.use('/api/admin-auth', require('./api/routes/admin-auth/route'));
app.use('/api/admin-users', require('./api/routes/admin-users/route'));
app.use('/api/preview-links', require('./api/routes/preview-links/route'));
app.use('/api/monitor', require('./api/routes/monitor/route'));
app.use('/api/worldline', require('./api/routes/worldline/route'));
app.use('/api/shippo', require('./api/routes/shippo/route'));
app.use('/api/docs', require('./api/routes/docs/route'));

// Uptime checks call this. It only answers OK when the database answers too.
app.get('/api/health', async (req, res) => {
  const { error } = await createAdminClient().from('store_settings').select('id').limit(1);
  if (error) console.error('Health check:', error.message);
  res.status(error ? 503 : 200).json({
    status: error ? 'DATABASE_DOWN' : 'OK',
    message: error ? 'The database does not answer' : 'E-commerce Backend API is running',
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

// Error handler
app.use((err, req, res, next) => {
  // A request that could not be read, for example broken JSON, is the caller's mistake.
  if (err.status >= 400 && err.status < 500) {
    const error = err.status === 413 ? 'This is too large to send.' : 'The request could not be read.';
    return res.status(err.status).json({ success: false, error, message: error });
  }
  console.error(err.stack);
  res.locals.reason = err.message;
  return res.status(500).json({ success: false, error: 'Internal server error', message: 'Something went wrong!' });
});

module.exports = app;
