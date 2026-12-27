const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readByIds } = require('../utils/readByIds');
const { startOfShopDay } = require('../utils/shopDay');
const { SettingsService } = require('./settingsService');

const rowsOf = async (query) => {
  const { data, error } = await query;
  if (error) throw new Error(`Database error: ${error.message}`);
  return data || [];
};

class ReportsService {
  /** Orders of whole days on the shop's clock, each with its items and the VAT rate the order was made with. */
  static async getOrders({ from, to, status }) {
    const db = createAdminClient();
    const start = startOfShopDay(from);
    const end = startOfShopDay(to, 1);
    let query = db.from('orders').select('*').order('created_at', { ascending: false }).order('id', { ascending: false });
    if (start) query = query.gte('created_at', start);
    if (end) query = query.lt('created_at', end);
    // Statuses are saved as "Delivered". The page sends "delivered".
    if (status) query = query.ilike('status', status.replace(/[%_\\]/g, ''));
    const orders = await rowsOf(query);

    const items = await readByIds(orders.map(({ id }) => id), (ids) =>
      db.from('order_items')
        .select('order_id, product_id, variant_id, product_type, product_name, variant_name, unit_price, quantity, total_price')
        .in('order_id', ids).order('id', { ascending: true }));
    const isMeal = (item) => item.product_type === 'special';
    const [products, settings] = await Promise.all([
      readByIds(items.filter((item) => !isMeal(item)).map((item) => item.product_id), (ids) => db.from('products').select('id, tax_percent').in('id', ids)),
      SettingsService.getSettings()
    ]);
    const rates = new Map(products.map((product) => [product.id, product.tax_percent]));

    const byOrder = new Map(orders.map((order) => [order.id, []]));
    items.forEach((item) => {
      // A meal can have the same number as a product. Meals, and products without a rate, use the rate of the shop.
      const own = isMeal(item) ? null : rates.get(item.product_id);
      byOrder.get(item.order_id).push({ ...item, tax_percent: own ?? settings?.tax_rate ?? null });
    });
    return orders.map((order) => ({ ...order, items: byOrder.get(order.id) }));
  }

  /** What the dashboard shows: this month and the one before it, plus the best sellers of all time. */
  static async getDashboard() {
    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - 1, 1);
    since.setUTCHours(-24, 0, 0, 0); // a day extra, whatever the clock of the browser says
    return rowsOf(createAdminClient().rpc('dashboard_overview', { p_since: since.toISOString() }));
  }
}

module.exports = { ReportsService };
