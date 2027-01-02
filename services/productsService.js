const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readAll } = require('../utils/readAll');
const { readNumber } = require('../utils/readNumber');
const { ShopError } = require('../utils/shopError');
const { saveWithStock } = require('./stockService');
const { VatRatesService } = require('./vatRatesService');

/** A field the form does not send keeps its value. An empty one is cleared. */
const keepOr = (value) => (value === undefined ? undefined : value || null);

const PRICE = { max: 100_000 };
const STOCK = { max: 100_000, isWhole: true };

/** The amounts of a product form, checked. */
const readAmounts = (data) => ({
  price: readNumber(data.price, 'The price', PRICE),
  original_price: data.originalPrice === undefined ? undefined : readNumber(data.originalPrice, 'The old price', { ...PRICE, isOptional: true })
});

/** Every product has its own web address. The same name somewhere else in the shop gets a number behind it. */
const findFreeSlug = async (client, slug, subcategoryId, ownId = null) => {
  for (let number = 1; number <= 50; number += 1) {
    const candidate = number === 1 ? slug : `${slug}-${number}`;
    let query = client.from('products').select('id, subcategory_id').eq('slug', candidate);
    if (ownId !== null) query = query.neq('id', ownId);
    const { data, error } = await query;
    if (error) throw new Error(`Database error: ${error.message}`);
    if (!data.length) return candidate;
    if (data.some((row) => Number(row.subcategory_id) === Number(subcategoryId))) {
      throw new ShopError('There is already a product with this name in this subcategory. Give it another name, for example with the pack size.', { code: 'double' });
    }
  }
  throw new ShopError('There are too many products with this name. Choose another name.', { code: 'double' });
};

class ProductsService {
  /** What the product list of the admin shows, without descriptions and pictures of every product. */
  static async getProductList() {
    const client = createAdminClient();
    const [products, variants] = await Promise.all([
      readAll(() => client.from('products').select('id, name, sku, price, subcategory_id, status, stock_quantity, low_stock_level, shipping_method, image_url')),
      readAll(() => client.from('product_variants').select('id, product_id, stock_quantity'))
    ]);
    const choices = new Map();
    for (const { product_id: id, stock_quantity: stock } of variants) {
      const known = choices.get(id) || { count: 0, stock: 0 };
      choices.set(id, { count: known.count + 1, stock: known.stock + Number(stock || 0) });
    }
    return products.map(({ stock_quantity: own, ...product }) => ({
      ...product,
      stock: choices.get(product.id)?.stock ?? Number(own || 0),
      variants: choices.get(product.id)?.count || 0
    }));
  }

  /** Publishes products or makes them drafts. A product without a price is not published. */
  static async setStatus(ids, status) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
    if (!wanted.length || wanted.length > 200 || !wanted.every((id) => Number.isInteger(id) && id > 0)) throw new Error('Choose between 1 and 200 products');
    if (!['active', 'inactive'].includes(status)) throw new Error('Status must be active or inactive');

    const client = createAdminClient();
    const { data: found, error } = await client.from('products').select('id, name, price, subcategory_id').in('id', wanted);
    if (error) throw new Error(`Database error: ${error.message}`);
    const isReady = (product) => status === 'inactive' || Number(product.price) > 0;
    const ready = found.filter(isReady);
    if (ready.length) {
      const { error: failed } = await client.from('products').update({ status, updated_at: new Date().toISOString() }).in('id', ready.map(({ id }) => id));
      if (failed) throw new Error(`Database error: ${failed.message}`);
    }

    // A published product in a hidden category is still not in the shop, so the admin is told.
    let hiddenCategories = [];
    if (status === 'active' && ready.length) {
      const [{ data: subs, error: subError }, { data: categories, error: categoryError }] = await Promise.all([
        client.from('subcategories').select('id, category_id'),
        client.from('categories').select('id, name, status')
      ]);
      if (subError || categoryError) throw new Error(`Database error: ${(subError || categoryError).message}`);
      const used = new Set(ready.map((product) => subs.find(({ id }) => id === product.subcategory_id)?.category_id));
      hiddenCategories = categories.filter((category) => used.has(category.id) && String(category.status).toLowerCase() !== 'active').map(({ name }) => name);
    }
    return { changed: ready.map(({ id }) => id), withoutPrice: found.filter((product) => !isReady(product)).map(({ id, name }) => ({ id, name })), hiddenCategories };
  }

  /** Gives several products the same stock. Of a product with variants, every variant gets it. */
  static async setStock(ids, stock) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(Number))];
    if (!wanted.length || wanted.length > 200 || !wanted.every((id) => Number.isInteger(id) && id > 0)) throw new Error('Choose between 1 and 200 products');
    if (!Number.isInteger(stock) || stock < 0 || stock > 100000) throw new Error('Stock must be a whole number from 0 to 100000');

    const client = createAdminClient();
    const { error } = await client.from('product_variants').update({ stock_quantity: stock }).in('product_id', wanted);
    if (error) throw new Error(`Database error: ${error.message}`);
    const { data, error: failed } = await client.from('products')
      .update({ stock_quantity: stock, in_stock: stock > 0, updated_at: new Date().toISOString() }).in('id', wanted).select('id');
    if (failed) throw new Error(`Database error: ${failed.message}`);
    return { changed: data.map(({ id }) => id) };
  }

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
      .maybeSingle();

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

    const amounts = readAmounts(productData);
    const adminClient = createAdminClient();
    const slug = await findFreeSlug(adminClient, productData.slug, productData.subcategoryId);
    const { data, error } = await adminClient
      .from('products')
      .insert({
        subcategory_id: productData.subcategoryId,
        name: productData.name,
        slug,
        description: productData.description || null,
        ...amounts,
        image_url: productData.imageUrl || null,
        discount_percentage: productData.discountPercentage || null,
        discount_color: productData.discountColor || null,
        rating: productData.rating || null,
        reviews: productData.reviews || null,
        in_stock: productData.inStock !== undefined ? productData.inStock : true,
        stock_quantity: readNumber(productData.stockQuantity || 0, 'The stock', STOCK),
        sku: productData.sku || null,
        vat_rate_id: await VatRatesService.readChoice(productData.vatRateId),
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

    const amounts = readAmounts(productData);
    const adminClient = createAdminClient();
    const slug = await findFreeSlug(adminClient, productData.slug, productData.subcategoryId, id);
    const vatRateId = await VatRatesService.readChoice(productData.vatRateId);
    // A field that is not sent keeps its value: a short request never empties or publishes a product.
    const data = await saveWithStock('products', id, {
      subcategory_id: productData.subcategoryId,
      name: productData.name,
      slug,
      description: keepOr(productData.description),
      ...amounts,
      image_url: keepOr(productData.imageUrl),
      discount_percentage: keepOr(productData.discountPercentage),
      discount_color: keepOr(productData.discountColor),
      rating: keepOr(productData.rating),
      reviews: keepOr(productData.reviews),
      in_stock: productData.inStock,
      sku: keepOr(productData.sku),
      vat_rate_id: vatRateId,
      shipping_method: keepOr(productData.shippingMethod),
      main_variant_id: keepOr(productData.mainVariantId),
      status: productData.status || undefined,
      weight: keepOr(productData.weight),
      origin: keepOr(productData.origin),
      updated_at: new Date().toISOString()
    }, productData);

    if (!data) {
      throw new Error('Product not found');
    }

    return data;
  }

  static async updateInventory(id, { stockQuantity, stockWas, inStock, lowStockLevel }) {
    const stock = readNumber(stockQuantity, 'The stock', STOCK);
    const data = await saveWithStock('products', id, {
      in_stock: inStock !== undefined ? Boolean(inStock) : stock > 0,
      low_stock_level: readNumber(lowStockLevel, 'The low stock level', { ...STOCK, isOptional: true }) ?? undefined,
      updated_at: new Date().toISOString()
    }, { stockQuantity: stock, stockWas });
    if (!data) throw new Error('Product not found');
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
