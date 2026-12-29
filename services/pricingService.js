// Works out what an order costs from the database. The browser only says what it wants to buy.
// The cart and checkout show the result of quote(), and priceOrder() charges by the same sums.
const { createAdminClient } = require('../supabase/config/supabaseClient');
const { CouponsService } = require('./couponsService');
const { DeliveryZonesService } = require('./deliveryZonesService');
const { ScheduledPricingService } = require('./scheduledPricingService');
const { SettingsService } = require('./settingsService');
const { ShopError } = require('../utils/shopError');

const MAX_QUANTITY = 1000;
const MAX_LINES = 200;
const DEFAULT_TAX_RATE = 5;

const refuse = (message, code) => {
  throw new ShopError(message, { status: 400, code });
};
const isEmpty = (value) => value === undefined || value === null || value === '';
const isNumber = (value) => !isEmpty(value) && Number.isFinite(Number(value));
// The small addition keeps 1.005 from being stored as 1.00499… and rounded down.
const toCents = (amount) => Math.round(Number(amount || 0) * 100 + 1e-7);
const toAmount = (cents) => cents / 100;

const isActive = (row) => !row.status || String(row.status).toLowerCase() === 'active';

const readLines = (items) => {
  if (!Array.isArray(items) || !items.length) refuse('Order items are required');
  if (items.length > MAX_LINES) refuse('This order has too many lines');
  const lines = new Map();
  for (const item of items) {
    const type = String(item?.product_type ?? item?.productType ?? (item?.is_special || item?.isSpecial ? 'special' : 'normal'))
      .trim()
      .toLowerCase() === 'special' ? 'special' : 'normal';
    const productId = Number(item?.product_id);
    const variantId = isEmpty(item?.variant_id) || type === 'special' ? null : Number(item.variant_id);
    const quantity = Number(item?.quantity);
    if (!Number.isSafeInteger(productId) || productId < 1) refuse('A product in this order is not valid');
    if (variantId !== null && (!Number.isSafeInteger(variantId) || variantId < 1)) refuse('A product option in this order is not valid');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      refuse(`Quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
    }
    const key = `${type}:${productId}:${variantId}`;
    const line = lines.get(key) || { type, productId, variantId, quantity: 0 };
    line.quantity += quantity;
    lines.set(key, line);
  }
  return [...lines.values()];
};

const readRows = async (table, columns, ids) => {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return new Map();
  const { data, error } = await createAdminClient().from(table).select(columns).in('id', wanted);
  if (error) throw new Error(`Database error: ${error.message}`);
  return new Map(data.map((row) => [Number(row.id), row]));
};

// Date, weekday and minutes in the shop's own time, wherever the server runs.
const shopTime = (now) => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit',
      weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(now).map(({ type, value }) => [type, value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday.toLowerCase(),
    minutes: Number(parts.hour) * 60 + Number(parts.minute)
  };
};

/** The reason a meal cannot be ordered now, or null. */
const mealProblem = (meal, quantity, now) => {
  const today = shopTime(now);
  const limit = Number(meal.bulk_order_limit);
  if (limit > 0 && quantity > limit) return `${meal.name} has a bulk order limit of ${limit}.`;
  const days = (meal.available_days || []).map((day) => String(day).trim().slice(0, 3).toLowerCase());
  if (days.length && !days.includes(today.weekday)) return `${meal.name} is not available today.`;
  if (meal.order_start_date && today.date < meal.order_start_date) return `${meal.name} ordering has not started yet.`;
  if (meal.order_end_date && today.date > meal.order_end_date) return `${meal.name} ordering has closed for this cycle.`;
  if (meal.preorder_only && meal.cutoff_time && today.date === meal.order_end_date) {
    const [hours, minutes] = String(meal.cutoff_time).split(':').map(Number);
    if (today.minutes > hours * 60 + minutes) return `${meal.name} is past the order-by time for this cycle.`;
  }
  return null;
};

const GONE = 'A product in this order is no longer available. Please remove it from your cart.';

const quoteReads = {
  getSchedules: ScheduledPricingService.getActiveSchedulesForQuote,
  getDeliveryZone: DeliveryZonesService.getQuoteDeliveryZone
};

const orderReads = {
  getSchedules: (lines, nowIso) => Promise.all(lines.map(({ productId, variantId, type }) =>
    ScheduledPricingService.getActiveScheduleForProduct(productId, nowIso, variantId, { productType: type })
  )),
  getDeliveryZone: async (place) => {
    const allowed = await DeliveryZonesService.isAddressAllowed(place);
    const zone = allowed ? await DeliveryZonesService.findMatchingZone(place) : null;
    return { allowed, zone };
  }
};

const priceLines = async (lines, now, shopRate, getSchedules) => {
  const normal = lines.filter((line) => line.type === 'normal');
  const [products, variants, meals, schedules] = await Promise.all([
    readRows(
      'products',
      'id, name, slug, price, original_price, image_url, weight, status, in_stock, stock_quantity, tax_percent, shipping_method, subcategory_id',
      normal.map((l) => l.productId)
    ),
    readRows('product_variants', 'id, product_id, name, price, original_price, stock_quantity', normal.map((l) => l.variantId)),
    readRows('special_products', '*', lines.filter((l) => l.type === 'special').map((l) => l.productId)),
    getSchedules(lines, now.toISOString())
  ]);
  const subcategories = await readRows('subcategories', 'id, category_id', [...products.values()].map((p) => p.subcategory_id));

  return lines.map((line, index) => {
    const isMeal = line.type === 'special';
    const product = (isMeal ? meals : products).get(line.productId);
    if (!product || !isActive(product)) {
      return { ...line, name: product?.name || null, sellable: false, problem: { message: GONE, code: 'unavailable' }, unitCents: 0, totalCents: 0, most: 0 };
    }
    const variant = line.variantId ? variants.get(line.variantId) : null;
    const plan = schedules[index];
    const unitCents = toCents(plan?.scheduled_price ?? variant?.price ?? product.price);
    const normalCents = toCents(plan?.normal_price ?? (variant || product).original_price);
    const stock = isMeal ? Infinity : Math.max(0, Number(variant?.stock_quantity ?? product.stock_quantity ?? 0));
    const limit = isMeal && Number(product.bulk_order_limit) > 0 ? Number(product.bulk_order_limit) : Infinity;

    let sellable = true;
    let problem = null;
    if (line.variantId && Number(variant?.product_id) !== line.productId) {
      sellable = false;
      problem = { message: `The chosen option of ${product.name} is no longer available.`, code: 'unavailable' };
    } else if (isMeal) {
      const message = mealProblem(product, line.quantity, now);
      if (message) problem = { message, code: 'unavailable' };
    } else if (product.in_stock === false || stock < 1) {
      sellable = false;
      problem = { message: `${product.name} is out of stock.`, code: 'stock' };
    } else if (line.quantity > stock) {
      problem = { message: `Only ${stock} of ${product.name} available.`, code: 'stock' };
    }
    if (!problem && !(unitCents > 0)) {
      sellable = false;
      problem = { message: `${product.name} has no valid price.`, code: 'unavailable' };
    }
    return {
      ...line,
      name: product.name,
      variantName: variant?.name || product.weight || null,
      imageUrl: product.image_url || null,
      sellable,
      problem,
      most: Math.min(stock, limit),
      unitCents,
      normalCents: normalCents > unitCents ? normalCents : null,
      totalCents: unitCents * line.quantity,
      taxRate: isMeal || !isNumber(product.tax_percent) ? shopRate : Number(product.tax_percent),
      freeShipping: String(product.shipping_method || '').toLowerCase() === 'free',
      categoryId: isMeal ? null : Number(subcategories.get(Number(product.subcategory_id))?.category_id) || null
    };
  });
};

const findCoupon = async (code, now) => {
  if (!code) return {};
  const coupon = await CouponsService.findByCode(code);
  const refused = (message) => ({ problem: { message, code: 'coupon' } });
  if (!coupon) return refused('Coupon not found');
  if (String(coupon.status).toLowerCase() !== 'active') return refused('Coupon is not active');
  if (coupon.expiry_date && new Date(coupon.expiry_date) < now) return refused('Coupon expired');
  if (coupon.usage_limit !== null && coupon.used_count >= coupon.usage_limit) return refused('Coupon usage limit reached');
  return { coupon };
};

const discountOf = (coupon, subtotal) => {
  const value = Number(coupon?.discount_value || 0);
  if (!(value > 0)) return 0;
  const cents = String(coupon.discount_type).toLowerCase() === 'fixed' ? toCents(value) : Math.round((subtotal * value) / 100 + 1e-7);
  return Math.min(subtotal, cents);
};

/** What delivery to this address costs, and what is still missing for free delivery or for an order at all. */
const priceDelivery = async (lines, address, settings, basket, getDeliveryZone) => {
  const place = { country: address.address_country, city: address.address_city, postal_code: address.address_postal_code };
  const nothing = { feeCents: 0, freeFromCents: null, countedCents: 0, minimumCents: null, excluded: [], problem: null };
  const { allowed, zone } = await getDeliveryZone(place);
  if (!allowed) {
    return { ...nothing, problem: { message: 'Delivery is not available in your area', code: 'delivery' } };
  }
  if (!zone) return nothing;

  const minimumCents = isNumber(zone.min_order_amount) ? toCents(zone.min_order_amount) : null;
  const problem = minimumCents !== null && basket < minimumCents
    ? { message: `Minimum order amount is €${toAmount(minimumCents).toFixed(2)} for this delivery zone.`, code: 'minimum' }
    : null;

  const paying = lines.filter((line) => !line.freeShipping);
  if (!paying.length) return { ...nothing, minimumCents, problem };
  const excludedIds = new Set((settings?.excluded_free_shipping_category_ids || []).map(Number));
  const counted = paying.filter((line) => !excludedIds.has(line.categoryId));
  const countedCents = counted.reduce((sum, line) => sum + line.totalCents, 0);
  const freeFromCents = isNumber(zone.conditional) ? toCents(zone.conditional) : null;
  const isFree = freeFromCents !== null && countedCents >= freeFromCents;
  return {
    feeCents: isFree || !isNumber(zone.delivery_fee) ? 0 : Math.max(0, toCents(zone.delivery_fee)),
    freeFromCents,
    countedCents,
    minimumCents,
    excluded: paying.filter((line) => excludedIds.has(line.categoryId)).map((line) => line.categoryId),
    problem
  };
};

/** All sums and everything that stops this order. Products that are sold out are left out of the sums. */
const assess = async ({ items, couponCode, address }, now, { getSchedules, getDeliveryZone }) => {
  const wanted = readLines(items);
  const isPickup = wanted.every((line) => line.type === 'special');
  const isMixed = !isPickup && wanted.some((line) => line.type === 'special');
  const settings = await SettingsService.getSettings();
  const shopRate = isNumber(settings?.tax_rate) ? Number(settings.tax_rate) : DEFAULT_TAX_RATE;
  const [all, { coupon = null, problem: couponProblem = null }] = await Promise.all([
    priceLines(wanted, now, shopRate, getSchedules),
    findCoupon(couponCode, now)
  ]);

  const lines = all.filter((line) => line.sellable);
  const subtotal = lines.reduce((sum, line) => sum + line.totalCents, 0);
  const discount = discountOf(coupon, subtotal);
  const delivery = isPickup || isMixed || !address || !lines.length
    ? null
    : await priceDelivery(lines, address, settings, subtotal - discount, getDeliveryZone);

  const taxes = new Map();
  for (const line of lines) {
    const taxable = subtotal ? line.totalCents - discount * (line.totalCents / subtotal) : 0;
    taxes.set(line.taxRate, (taxes.get(line.taxRate) || 0) + (taxable * line.taxRate) / 100);
  }
  const tax = Math.round([...taxes.values()].reduce((sum, amount) => sum + amount, 0) + 1e-7);
  const shipping = delivery?.feeCents || 0;

  const problems = [
    isMixed && { message: 'Meals are pickup-only and must be ordered separately (no mixed cart).', code: 'mixed' },
    ...all.map((line) => line.problem),
    couponProblem,
    delivery?.problem
  ].filter(Boolean);

  return {
    all, isPickup, isMixed, coupon, delivery, taxes, problems,
    totals: {
      subtotal: toAmount(subtotal),
      shipping_fee: toAmount(shipping),
      tax_amount: toAmount(tax),
      discount_amount: toAmount(discount),
      total_amount: toAmount(subtotal - discount + shipping + tax)
    }
  };
};

const missing = (target, now) => (target === null ? null : toAmount(Math.max(0, target - now)));

class PricingService {
  /** What the cart and checkout show. Never refuses: it tells what is wrong. */
  static async quote({ items, couponCode, address }, now = new Date()) {
    const result = await assess({ items, couponCode, address }, now, quoteReads);
    const { delivery, totals } = result;
    const excluded = await readRows('categories', 'id, name', delivery?.excluded || []);
    return {
      is_pickup: result.isPickup,
      is_mixed: result.isMixed,
      items: result.all.map((line) => ({
        product_id: line.productId,
        variant_id: line.variantId,
        product_type: line.type,
        name: line.name,
        variant_name: line.variantName ?? null,
        image_url: line.imageUrl ?? null,
        quantity: line.quantity,
        most: Number.isFinite(line.most) ? line.most : null,
        available: line.sellable,
        problem: line.problem?.message ?? null,
        tax_rate: line.taxRate ?? null,
        unit_price: toAmount(line.unitCents),
        normal_price: line.normalCents ? toAmount(line.normalCents) : null,
        total_price: toAmount(line.totalCents)
      })),
      coupon: result.coupon ? { code: result.coupon.code } : null,
      // null until an address is known, and for orders that are picked up.
      delivery: delivery && {
        allowed: delivery.problem?.code !== 'delivery',
        free_from: delivery.freeFromCents === null ? null : toAmount(delivery.freeFromCents),
        missing_for_free: delivery.feeCents ? missing(delivery.freeFromCents, delivery.countedCents) : null,
        minimum: delivery.minimumCents === null ? null : toAmount(delivery.minimumCents),
        missing_for_minimum: missing(delivery.minimumCents, toCents(totals.subtotal - totals.discount_amount)),
        not_counted: [...excluded.values()].map((category) => category.name)
      },
      taxes: [...result.taxes].sort(([a], [b]) => a - b).map(([rate, cents]) => ({ rate, amount: toAmount(Math.round(cents + 1e-7)) })),
      problems: result.problems,
      totals
    };
  }

  /** For placing an order. Refuses with the first thing that is wrong. */
  static async priceOrder({ items, couponCode, address }, now = new Date()) {
    const { all, isPickup, coupon, totals, problems } = await assess({ items, couponCode, address }, now, orderReads);
    if (problems.length) refuse(problems[0].message, problems[0].code);
    return {
      isPickup,
      coupon,
      totals,
      items: all.map((line) => ({
        product_id: line.productId,
        variant_id: line.variantId,
        product_type: line.type,
        product_name: line.name,
        variant_name: line.variantName,
        unit_price: toAmount(line.unitCents),
        quantity: line.quantity,
        total_price: toAmount(line.totalCents)
      }))
    };
  }
}

module.exports = { PricingService, toCents };
