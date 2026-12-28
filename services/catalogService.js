const { createAdminClient } = require('../supabase/config/supabaseClient');

class CatalogService {
  /** Every category with its subcategories, also the hidden and empty ones, without the products in them. For the admin. */
  static async getTree() {
    const client = createAdminClient();
    const inOrder = (table) => client.from(table).select('*').order('sort_order', { ascending: true }).order('id', { ascending: true });
    const [categories, subcategories] = await Promise.all([inOrder('categories'), inOrder('subcategories')]);
    const error = categories.error || subcategories.error;
    if (error) throw new Error(`Database error: ${error.message}`);
    return categories.data.map(({ id, name, slug, description, image_url: image, status }) => ({
      id, name, slug, description, image, status,
      subcategories: subcategories.data
        .filter((sub) => sub.category_id === id)
        .map((sub) => ({ id: sub.id, name: sub.name, slug: sub.slug, image: sub.image_url }))
    }));
  }

  static async getCatalog(options = {}) {
    const includeInactive = options.includeInactive === true;
    const includeEmpty = options.includeEmpty === true;
    const adminClient = createAdminClient();
    const [{ data: categories, error: catErr }, { data: subcategories, error: subErr }, { data: products, error: prodErr }, { data: productImages, error: imgErr }, { data: variants, error: varErr }] =
      await Promise.all([
        adminClient.from('categories').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        adminClient.from('subcategories').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        adminClient.from('products').select('*').order('id', { ascending: true }),
        adminClient.from('product_images').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        adminClient.from('product_variants').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true })
      ]);

    if (catErr || subErr || prodErr || imgErr || varErr) {
      const err = catErr || subErr || prodErr || imgErr || varErr;
      throw new Error(`Database error: ${err.message}`);
    }

    const normalizeStatus = (value) => String(value || '').toLowerCase().trim();
    const isActiveStatus = (value) => normalizeStatus(value) === 'active';

    const filteredProducts = includeInactive ? products : products.filter(p => isActiveStatus(p.status));
    const productsBySub = new Map();
    filteredProducts.forEach(product => {
      const list = productsBySub.get(product.subcategory_id) || [];
      const gallery = productImages.filter(img => img.product_id === product.id).map(img => img.image_url);
      const productVariants = variants.filter(v => v.product_id === product.id).map(v => ({
        id: v.id,
        name: v.name,
        type: v.type,
        price: v.price,
        originalPrice: v.original_price,
        discountPercentage: v.discount_percentage,
        discountColor: v.discount_color,
        stockQuantity: v.stock_quantity,
        sku: v.sku
      }));
      list.push({
        id: product.id,
        name: product.name,
        slug: product.slug,
        price: Number(product.price),
        originalPrice: product.original_price,
        imageUrl: product.image_url,
        discountPercentage: product.discount_percentage,
        discountColor: product.discount_color,
        description: product.description,
        rating: product.rating,
        reviews: product.reviews,
        inStock: product.in_stock,
        stockQuantity: product.stock_quantity,
        sku: product.sku,
        taxPercent: product.tax_percent,
        shippingMethod: product.shipping_method,
        mainVariantId: product.main_variant_id,
        status: product.status,
        weight: product.weight,
        origin: product.origin,
        imageGallery: gallery,
        variants: productVariants
      });
      productsBySub.set(product.subcategory_id, list);
    });

    const subcategoriesByCategory = new Map();
    subcategories.forEach(sub => {
      const productsForSub = productsBySub.get(sub.id) || [];
      if (!includeEmpty && productsForSub.length === 0) {
        return;
      }
      const list = subcategoriesByCategory.get(sub.category_id) || [];
      list.push({
        id: sub.id,
        name: sub.name,
        slug: sub.slug,
        image: sub.image_url,
        products: productsForSub
      });
      subcategoriesByCategory.set(sub.category_id, list);
    });

    const filteredCategories = includeInactive
      ? categories
      : categories.filter(cat => isActiveStatus(cat.status));

    const catalog = filteredCategories
      .map(cat => {
        const subcats = subcategoriesByCategory.get(cat.id) || [];
        if (!includeEmpty && subcats.length === 0) {
          return null;
        }
        return {
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          description: cat.description,
          image: cat.image_url,
          status: cat.status,
          subcategories: subcats
        };
      })
      .filter(Boolean);

    return catalog;
  }
}

module.exports = { CatalogService };
