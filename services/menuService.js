const { createAdminClient } = require('../supabase/config/supabaseClient');
const { AnnouncementBarService } = require('./announcementBarService');
const { DealsService } = require('./dealsService');
const { SettingsService } = require('./settingsService');
const { WelcomeService } = require('./welcomeService');

const isActive = (row) => String(row.status || '').trim().toLowerCase() === 'active';

const read = async (table, columns, order = ['id']) => {
  const query = createAdminClient().from(table).select(columns);
  const { data, error } = await order.reduce((sorted, column) => sorted.order(column, { ascending: true }), query);
  if (error) throw new Error(`Database error: ${error.message}`);
  return data || [];
};

const pick = ({ id, name, slug, image_url: image }) => ({ id, name, slug, image });

class MenuService {
  /** The same categories the shop shows: active ones that have at least one active product. */
  static async getMenu() {
    const [categories, subcategories, products, specials, specialSubs, settings, announcement, deals, welcome] = await Promise.all([
      read('categories', 'id, name, slug, image_url, status, sort_order', ['sort_order', 'id']),
      read('subcategories', 'id, name, slug, image_url, category_id, sort_order', ['sort_order', 'id']),
      read('products', 'id, subcategory_id, status'),
      read('special_categories', 'id, name, slug, image_url, status'),
      read('special_subcategories', 'id, name, slug, image_url, category_id, status'),
      SettingsService.getPublicSettings(),
      AnnouncementBarService.getLatest(),
      DealsService.list(),
      WelcomeService.getPublicOffer()
    ]);
    const filled = new Set(products.filter(isActive).map((product) => product.subcategory_id));
    const withSubs = (list, subs) =>
      list.map((item) => ({ ...pick(item), subcategories: subs.filter((sub) => sub.category_id === item.id).map(pick) }));

    const shown = withSubs(categories.filter(isActive), subcategories.filter((sub) => filled.has(sub.id)))
      .filter((category) => category.subcategories.length);
    const open = new Set(shown.flatMap((category) => category.subcategories.map(({ id }) => id)));

    return {
      categories: shown,
      specialCategories: withSubs(specials.filter(isActive), specialSubs.filter(isActive)),
      hasDeals: deals.some((deal) => open.has(deal.subcategory_id)),
      welcome,
      announcement,
      settings
    };
  }
}

module.exports = { MenuService };
