const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readNumber } = require('../utils/readNumber');
const { ShopError, fromDatabase } = require('../utils/shopError');

const STILL_USED = ['23503', '23001'];

class VatRatesService {
  /** For the admin: every rate with the number of products and meals that use it. */
  static async list() {
    const { data, error } = await createAdminClient().rpc('vat_rate_list');
    if (error) throw fromDatabase(error);
    return data;
  }

  /** For prices: the percentage of a rate, or of the default rate when a product has none. */
  static async reader() {
    const { data, error } = await createAdminClient().from('vat_rates').select('id, percentage, is_default');
    if (error) throw fromDatabase(error);
    const standard = data.find((rate) => rate.is_default);
    if (!standard) throw new Error('There is no default VAT rate');
    const known = new Map(data.map(({ id, percentage }) => [Number(id), Number(percentage)]));
    return (id) => known.get(Number(id)) ?? Number(standard.percentage);
  }

  static async save(id, { name, percentage, status = 'active', is_default: isDefault = false } = {}) {
    const text = String(name ?? '').trim();
    if (!text || text.length > 40) throw new ShopError('Give the rate a name of at most 40 characters', { status: 400, code: 'name' });
    if (!['active', 'inactive'].includes(status)) throw new ShopError('Status must be active or inactive', { status: 400, code: 'status' });
    const { data, error } = await createAdminClient().rpc('save_vat_rate', {
      p_id: id, p_name: text, p_percentage: readNumber(percentage, 'The percentage', { max: 100 }), p_status: status, p_is_default: isDefault === true
    });
    if (error) throw fromDatabase(error);
    return data;
  }

  static async remove(id) {
    const rate = (await VatRatesService.list()).find((row) => Number(row.id) === id);
    if (!rate) throw new ShopError('This VAT rate no longer exists', { status: 404, code: 'missing' });
    if (rate.is_default) throw new ShopError('The default rate cannot be deleted. Make another rate the default first.', { code: 'default' });
    const { error } = await createAdminClient().from('vat_rates').delete().eq('id', id);
    if (STILL_USED.includes(error?.code)) {
      throw new ShopError(`${rate.name} is used by ${rate.products} products and ${rate.meals} meals. Switch it off instead, or give them another rate first.`, { code: 'in_use' });
    }
    if (error) throw fromDatabase(error);
  }

  /** The rate a product or meal is saved with. undefined: not changed. null: the default rate. */
  static async readChoice(value) {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const id = readNumber(value, 'The VAT rate', { min: 1, max: Number.MAX_SAFE_INTEGER, isWhole: true });
    const { data, error } = await createAdminClient().from('vat_rates').select('id').eq('id', id).maybeSingle();
    if (error) throw fromDatabase(error);
    if (!data) throw new ShopError('This VAT rate no longer exists. Choose another one.', { status: 400, code: 'vat_rate' });
    return id;
  }
}

module.exports = { VatRatesService };
