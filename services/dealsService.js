const { createAdminClient } = require('../supabase/config/supabaseClient');
const { priceNow } = require('../utils/prices');
const { ScheduledPricingService } = require('./scheduledPricingService');

const read = async (table, columns) => {
  const { data, error } = await createAdminClient().from(table).select(columns).order('id', { ascending: true });
  if (error) throw new Error(`Database error: ${error.message}`);
  return data || [];
};

/** Tulsi Deals: every active product that costs less than before, now. Nobody has to put a product in or take it out. */
class DealsService {
  /** One row per product. `variant_id` is the size that has the deal: the one the shop shows first when it is on offer, else the first. */
  static async list() {
    const [products, variants, plans] = await Promise.all([
      read('products', 'id, subcategory_id, price, original_price, status, main_variant_id'),
      read('product_variants', 'id, product_id, price, original_price, sort_order'),
      ScheduledPricingService.getActiveSchedules()
    ]);
    const planOf = (productId, variantId) => plans.find((plan) =>
      (plan.product_type ?? 'normal') === 'normal' && Number(plan.product_id) === Number(productId) &&
      (variantId === null || Number(plan.variant_id) === Number(variantId)));
    const isDeal = (row, productId, variantId) => Boolean(priceNow(row, planOf(productId, variantId)).normalCents);

    return products.filter(({ status }) => String(status || '').trim().toLowerCase() === 'active').flatMap((product) => {
      const sizes = variants.filter((variant) => Number(variant.product_id) === Number(product.id))
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
      const onDeal = sizes.filter((variant) => isDeal(variant, product.id, variant.id));
      if (sizes.length ? !onDeal.length : !isDeal(product, product.id, null)) return [];
      const shown = onDeal.find(({ id }) => Number(id) === Number(product.main_variant_id)) ?? onDeal[0];
      return [{ product_id: product.id, variant_id: shown?.id ?? null, subcategory_id: product.subcategory_id }];
    });
  }
}

module.exports = { DealsService };
