const { createAdminClient } = require('../supabase/config/supabaseClient');

class ProductsService {
  /** Stock, promised stock and choices of every product, for the inventory page. */
  static async getStockOverview() {
    const { data, error } = await createAdminClient().rpc('stock_overview');
    if (error) throw new Error(`Database error: ${error.message}`);
    return data;
  }

  static async getAllProducts() {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('products')
      .select('*')
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    const products = data || [];
    if (products.length === 0) return [];

    const productIds = products.map((product) => product.id);
    const { data: variants, error: variantsError } = await adminClient
      .from('product_variants')
      .select('*')
      .in('product_id', productIds)
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (variantsError) {
      throw new Error(`Database error: ${variantsError.message}`);
    }

    const variantsByProduct = new Map();
    (variants || []).forEach((variant) => {
      const list = variantsByProduct.get(variant.product_id) || [];
      list.push({
        id: variant.id,
        name: variant.name,
        type: variant.type,
        price: variant.price,
        originalPrice: variant.original_price,
        discountPercentage: variant.discount_percentage,
        discountColor: variant.discount_color,
        stockQuantity: variant.stock_quantity,
        sku: variant.sku,
        sortOrder: variant.sort_order
      });
      variantsByProduct.set(variant.product_id, list);
    });

    return products.map((product) => ({
      ...product,
      variants: variantsByProduct.get(product.id) || []
    }));
  }

  static async getProductById(id) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('products')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Product not found');
    }

    let subcategory = null;
    let category = null;

    if (data.subcategory_id) {
      const { data: sub, error: subErr } = await adminClient
        .from('subcategories')
        .select('*')
        .eq('id', data.subcategory_id)
        .single();
      if (subErr) {
        throw new Error(`Database error: ${subErr.message}`);
      }
      subcategory = sub || null;

      if (subcategory?.category_id) {
        const { data: cat, error: catErr } = await adminClient
          .from('categories')
          .select('*')
          .eq('id', subcategory.category_id)
          .single();
        if (catErr) {
          throw new Error(`Database error: ${catErr.message}`);
        }
        category = cat || null;
      }
    }

    return {
      ...data,
      category_id: category?.id ?? null,
      category_slug: category?.slug || null,
      category_name: category?.name || null,
      subcategory_slug: subcategory?.slug || null,
      subcategory_name: subcategory?.name || null
    };
  }

  static async getProductBySlug(slug) {
    const adminClient = createAdminClient();
    const { data: product, error } = await adminClient
      .from('products')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();

    if (error && error.code !== 'PGRST116') {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!product) {
      throw new Error('Product not found');
    }

    let subcategory = null;
    let category = null;

    if (product.subcategory_id) {
      const { data: sub, error: subErr } = await adminClient
        .from('subcategories')
        .select('*')
        .eq('id', product.subcategory_id)
        .single();
      if (subErr) {
        throw new Error(`Database error: ${subErr.message}`);
      }
      subcategory = sub || null;

      if (subcategory?.category_id) {
        const { data: cat, error: catErr } = await adminClient
          .from('categories')
          .select('*')
          .eq('id', subcategory.category_id)
          .single();
        if (catErr) {
          throw new Error(`Database error: ${catErr.message}`);
        }
        category = cat || null;
      }
    }

    return {
      ...product,
      category_slug: category?.slug || null,
      category_name: category?.name || null,
      subcategory_slug: subcategory?.slug || null,
      subcategory_name: subcategory?.name || null
    };
  }

  static async createProduct(productData) {
    if (!productData.subcategoryId || !productData.name || !productData.slug || productData.price === undefined) {
      throw new Error('Subcategory, name, slug, and price are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('products')
      .insert({
        subcategory_id: productData.subcategoryId,
        name: productData.name,
        slug: productData.slug,
        description: productData.description || null,
        price: productData.price,
        original_price: productData.originalPrice || null,
        image_url: productData.imageUrl || null,
        discount_percentage: productData.discountPercentage || null,
        discount_color: productData.discountColor || null,
        rating: productData.rating || null,
        reviews: productData.reviews || null,
        in_stock: productData.inStock !== undefined ? productData.inStock : true,
        stock_quantity: productData.stockQuantity || 0,
        sku: productData.sku || null,
        tax_percent: productData.taxPercent || null,
        shipping_method: productData.shippingMethod || null,
        main_variant_id: productData.mainVariantId || null,
        status: productData.status || 'active',
        weight: productData.weight || null,
        origin: productData.origin || null
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data;
  }

  static async updateProduct(id, productData) {
    if (!productData.subcategoryId || !productData.name || !productData.slug || productData.price === undefined) {
      throw new Error('Subcategory, name, slug, and price are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('products')
      .update({
        subcategory_id: productData.subcategoryId,
        name: productData.name,
        slug: productData.slug,
        description: productData.description || null,
        price: productData.price,
        original_price: productData.originalPrice || null,
        image_url: productData.imageUrl || null,
        discount_percentage: productData.discountPercentage || null,
        discount_color: productData.discountColor || null,
        rating: productData.rating || null,
        reviews: productData.reviews || null,
        in_stock: productData.inStock !== undefined ? productData.inStock : true,
        stock_quantity: productData.stockQuantity || 0,
        sku: productData.sku || null,
        tax_percent: productData.taxPercent || null,
        shipping_method: productData.shippingMethod || null,
        main_variant_id: productData.mainVariantId || null,
        status: productData.status || 'active',
        weight: productData.weight || null,
        origin: productData.origin || null,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Product not found');
    }

    return data;
  }

  static async updateInventory(id, { stockQuantity, inStock, lowStockLevel }) {
    if (stockQuantity === undefined || stockQuantity === null || Number.isNaN(Number(stockQuantity))) {
      throw new Error('Stock quantity is required');
    }

    const adminClient = createAdminClient();
    const normalizedStock = Number(stockQuantity);
    const payload = {
      stock_quantity: normalizedStock,
      in_stock: inStock !== undefined ? Boolean(inStock) : normalizedStock > 0,
      updated_at: new Date().toISOString()
    };
    if (lowStockLevel !== undefined && lowStockLevel !== null && !Number.isNaN(Number(lowStockLevel))) {
      payload.low_stock_level = Number(lowStockLevel);
    }

    const { data, error } = await adminClient
      .from('products')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Product not found');
    }

    return data;
  }

  static async deleteProduct(id) {
    const adminClient = createAdminClient();
    const { error } = await adminClient
      .from('products')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
  }

  static async uploadMainImage(fileBuffer, fileName, contentType) {
    const adminClient = createAdminClient();
    const timestamp = Date.now();
    const uniqueFileName = `products/main/${timestamp}-${fileName}`;

    const { data, error } = await adminClient.storage
      .from('ecommerce')
      .upload(uniqueFileName, fileBuffer, {
        contentType: contentType,
        upsert: false
      });

    if (error) {
      throw new Error(`Storage upload error: ${error.message}`);
    }

    const { data: { publicUrl } } = adminClient.storage
      .from('ecommerce')
      .getPublicUrl(uniqueFileName);

    return {
      path: data.path,
      publicUrl: publicUrl,
      fileName: uniqueFileName
    };
  }
}

module.exports = { ProductsService };
