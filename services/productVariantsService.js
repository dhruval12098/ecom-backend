const { createAdminClient } = require('../supabase/config/supabaseClient');

const { readNumber } = require('../utils/readNumber');
const { saveWithStock } = require('./stockService');

const keepOr = (value) => (value === undefined ? undefined : value || null);
const readPrices = (variant) => ({
  price: readNumber(variant.price, 'The price of a variant', { above: 0, max: 100_000 }),
  // A short save, such as only the stock, keeps the old price.
  original_price: variant.originalPrice === undefined ? undefined : readNumber(variant.originalPrice, 'The old price of a variant', { max: 100_000, isOptional: true }) || null
});

class ProductVariantsService {
  static async getByProduct(productId) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('product_variants')
      .select('*')
      .eq('product_id', productId)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data || [];
  }

  static async addVariant(productId, variant) {
    if (!variant.name || !variant.price) {
      throw new Error('Variant name and price are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('product_variants')
      .insert({
        product_id: productId,
        name: variant.name,
        type: variant.type || null,
        ...readPrices(variant),
        discount_percentage: variant.discountPercentage || null,
        discount_color: variant.discountColor || null,
        stock_quantity: readNumber(variant.stockQuantity || 0, 'The stock of a variant', { max: 100_000, isWhole: true }),
        sku: variant.sku || null,
        sort_order: variant.sortOrder || 0
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data;
  }

  static async updateVariant(id, variant) {
    if (!variant.name || !variant.price) {
      throw new Error('Variant name and price are required');
    }
    const data = await saveWithStock('product_variants', id, {
      name: variant.name,
      type: keepOr(variant.type),
      ...readPrices(variant),
      discount_percentage: keepOr(variant.discountPercentage),
      discount_color: keepOr(variant.discountColor),
      sku: keepOr(variant.sku),
      sort_order: variant.sortOrder ?? undefined
    }, variant);
    if (!data) throw new Error('Variant not found');
    return data;
  }

  static async deleteVariant(id) {
    const adminClient = createAdminClient();
    const { error } = await adminClient
      .from('product_variants')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
  }
}

module.exports = { ProductVariantsService };
