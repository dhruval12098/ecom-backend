const { createAdminClient } = require('../supabase/config/supabaseClient');

const activeAt = (nowIso, columns = '*') => createAdminClient()
  .from('scheduled_pricing')
  .select(columns)
  .eq('status', 'active')
  .lte('start_at', nowIso)
  .gte('end_at', nowIso);

const { readNumber } = require('../utils/readNumber');

const readPrices = (payload) => ({
  normal_price: readNumber(payload.normalPrice, 'The normal price', { above: 0, max: 100_000 }),
  scheduled_price: readNumber(payload.scheduledPrice, 'The planned price', { above: 0, max: 100_000 }),
  discount_percent: readNumber(payload.discountPercent, 'The discount', { max: 100, isOptional: true }) || null
});

class ScheduledPricingService {
  static async getActiveScheduleForProduct(productId, nowIso, variantId = null, options = {}) {
    const productType = String(options.productType || 'normal').toLowerCase();
    const specialProductId = options.specialProductId ?? null;
    let query = activeAt(nowIso);

    if (productType === 'special') {
      const targetId = specialProductId ?? productId;
      query = query.eq('special_product_id', targetId).eq('product_type', 'special');
    } else {
      query = query.eq('product_id', productId).or('product_type.is.null,product_type.eq.normal');
      if (variantId !== null && variantId !== undefined) {
        query = query.eq('variant_id', variantId);
      }
    }

    const { data, error } = await query
      .order('start_at', { ascending: false })
      .limit(1);

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return (data && data.length > 0) ? data[0] : null;
  }

  static async getActiveSchedulesForQuote(lines, nowIso) {
    const read = async (type) => {
      const ids = [...new Set(lines.filter((line) => line.type === type).map((line) => line.productId))];
      if (!ids.length) return [];
      const active = activeAt(nowIso, 'product_id, special_product_id, variant_id, start_at, scheduled_price, normal_price');
      const query = type === 'special'
        ? active.in('special_product_id', ids).eq('product_type', 'special')
        : active.in('product_id', ids).or('product_type.is.null,product_type.eq.normal');
      const { data, error } = await query.order('start_at', { ascending: false });
      if (error) throw new Error(`Database error: ${error.message}`);
      return data || [];
    };

    const [normal, special] = await Promise.all([read('normal'), read('special')]);
    return Promise.all(lines.map(({ productId, variantId, type }) => {
      const matches = type === 'special'
        ? special.filter((plan) => Number(plan.special_product_id) === productId)
        : normal.filter((plan) => Number(plan.product_id) === productId && (variantId === null || Number(plan.variant_id) === variantId));
      const [first, second] = matches;
      // Keep the existing single-product lookup for plans with the same winning start time.
      if (first && second && first.start_at === second.start_at) {
        return ScheduledPricingService.getActiveScheduleForProduct(productId, nowIso, variantId, { productType: type });
      }
      return first ?? null;
    }));
  }

  /** Newest first, so the first match for a product is the one that counts. */
  static async getActiveSchedules() {
    const now = new Date().toISOString();
    const { data, error } = await createAdminClient()
      .from('scheduled_pricing')
      .select('id, product_type, product_id, special_product_id, variant_id, normal_price, scheduled_price, discount_percent, schedule_type, start_at, end_at')
      .eq('status', 'active')
      .lte('start_at', now)
      .gte('end_at', now)
      .order('start_at', { ascending: false });
    if (error) throw new Error(`Database error: ${error.message}`);
    return data || [];
  }

  static async getAllSchedules() {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('scheduled_pricing')
      .select('*, products(name)')
      .order('start_at', { ascending: false })
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data || [];
  }

  static async getScheduleById(id) {
    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('scheduled_pricing')
      .select('*, products(name)')
      .eq('id', id)
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Schedule not found');
    }

    return data;
  }

  static async createSchedule(payload) {
    const productType = String(payload.productType || 'normal').toLowerCase();
    const isSpecial = productType === 'special';
    const targetProductId = isSpecial ? payload.specialProductId : payload.productId;
    if (!targetProductId || !payload.normalPrice || !payload.scheduledPrice || !payload.startAt || !payload.endAt) {
      throw new Error('Product, normal price, scheduled price, start, and end are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('scheduled_pricing')
      .insert({
        product_id: isSpecial ? null : payload.productId,
        special_product_id: isSpecial ? payload.specialProductId : null,
        product_type: isSpecial ? 'special' : 'normal',
        variant_id: isSpecial ? null : payload.variantId || null,
        ...readPrices(payload),
        schedule_type: payload.scheduleType || 'discount_campaign',
        start_at: payload.startAt,
        end_at: payload.endAt,
        status: payload.status || 'scheduled',
        notes: payload.notes || null
      })
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    return data;
  }

  static async updateSchedule(id, payload) {
    const productType = String(payload.productType || 'normal').toLowerCase();
    const isSpecial = productType === 'special';
    const targetProductId = isSpecial ? payload.specialProductId : payload.productId;
    if (!targetProductId || !payload.normalPrice || !payload.scheduledPrice || !payload.startAt || !payload.endAt) {
      throw new Error('Product, normal price, scheduled price, start, and end are required');
    }

    const adminClient = createAdminClient();
    const { data, error } = await adminClient
      .from('scheduled_pricing')
      .update({
        product_id: isSpecial ? null : payload.productId,
        special_product_id: isSpecial ? payload.specialProductId : null,
        product_type: isSpecial ? 'special' : 'normal',
        variant_id: isSpecial ? null : payload.variantId || null,
        ...readPrices(payload),
        schedule_type: payload.scheduleType || 'discount_campaign',
        start_at: payload.startAt,
        end_at: payload.endAt,
        status: payload.status || 'scheduled',
        notes: payload.notes || null,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }

    if (!data) {
      throw new Error('Schedule not found');
    }

    return data;
  }

  static async deleteSchedule(id) {
    const adminClient = createAdminClient();
    const { error } = await adminClient
      .from('scheduled_pricing')
      .delete()
      .eq('id', id);

    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
  }
}

module.exports = { ScheduledPricingService };
