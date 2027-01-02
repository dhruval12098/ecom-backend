const { createAdminClient } = require('../supabase/config/supabaseClient');
const { HomepageSectionDefsService } = require('./homepageSectionDefsService');
const { readAll } = require('../utils/readAll');

const byPlace = (a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0) || a.id - b.id;

class HomepageSectionsService {
  /** For the admin: every section with its products, in one answer. Only what the page shows is read. */
  static async getOverview() {
    const client = createAdminClient();
    const [defs, rows] = await Promise.all([
      HomepageSectionDefsService.listAll(),
      readAll(() => client.from('homepage_sections').select('id, section_key, product_id, variant_id, sort_order'))
    ]);
    const read = async (table, field) => {
      const ids = [...new Set(rows.map((row) => row[field]).filter(Boolean))];
      const found = ids.length ? await readAll(() => client.from(table).select('id, name, price').in('id', ids)) : [];
      return new Map(found.map((row) => [row.id, row]));
    };
    const [products, variants] = await Promise.all([read('products', 'product_id'), read('product_variants', 'variant_id')]);
    const items = {};
    for (const row of rows.sort(byPlace)) {
      (items[row.section_key] ||= []).push({ ...row, product: products.get(row.product_id) || null, variant: variants.get(row.variant_id) || null });
    }
    return { defs, items };
  }

  /** For the admin: every product and size that can be put in a section. */
  static async getChoices() {
    const client = createAdminClient();
    const [products, variants] = await Promise.all([
      readAll(() => client.from('products').select('id, name, price')),
      readAll(() => client.from('product_variants').select('id, product_id, name, type, price, sort_order'))
    ]);
    const sizes = new Map();
    for (const { product_id: id, ...variant } of variants.sort(byPlace)) sizes.set(id, [...(sizes.get(id) || []), variant]);
    return products.map((product) => ({ ...product, variants: sizes.get(product.id) || [] }));
  }

  static async listBySection(section) {
    if (!section) {
      throw new Error('Section is required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('homepage_sections')
      .select('*')
      .eq('section_key', section)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    const rows = data || [];

    const productIds = rows.map((row) => row.product_id).filter(Boolean);
    const variantIds = rows.map((row) => row.variant_id).filter(Boolean);

    if (productIds.length === 0) {
      return rows.map((row) => ({ ...row, product: null }));
    }

    const { data: products, error: productError } = await adminClient
      .from('products')
      .select('*')
      .in('id', productIds);

    if (productError) {
      throw new Error(`Database error: ${productError.message}`);
    }

    const productMap = new Map((products || []).map((product) => [product.id, product]));
    let variantMap = new Map();

    if (variantIds.length > 0) {
      const { data: variants, error: variantError } = await adminClient
        .from('product_variants')
        .select('*')
        .in('id', variantIds);

      if (variantError) {
        throw new Error(`Database error: ${variantError.message}`);
      }

      variantMap = new Map((variants || []).map((variant) => [variant.id, variant]));
    }

    return rows.map((row) => ({
      ...row,
      product: productMap.get(row.product_id) || null,
      variant: row.variant_id ? variantMap.get(row.variant_id) || null : null
    }));
  }

  static async addProduct(section, productId, variantId = null) {
    if (!section || !productId) {
      throw new Error('Section and productId are required');
    }

    const adminClient = createAdminClient();
    let existingQuery = adminClient
      .from('homepage_sections')
      .select('*')
      .eq('section_key', section)
      .eq('product_id', productId);

    if (variantId === null || variantId === undefined || variantId === '') {
      existingQuery = existingQuery.is('variant_id', null);
    } else {
      existingQuery = existingQuery.eq('variant_id', Number(variantId));
    }

    const { data: existing, error: existingError } = await existingQuery.maybeSingle();

    if (existingError) {
      throw new Error(`Database error: ${existingError.message}`);
    }

    if (existing) {
      return existing;
    }

    const { data, error } = await adminClient
      .from('homepage_sections')
      .insert({
        section_key: section,
        product_id: productId,
        variant_id: variantId === null || variantId === undefined || variantId === '' ? null : Number(variantId)
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data;
  }

  static async removeById(id) {
    const adminClient = createAdminClient();
    const { error } = await adminClient
      .from('homepage_sections')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
  }
}

module.exports = { HomepageSectionsService };
