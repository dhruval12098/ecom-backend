const { createAdminClient } = require('../supabase/config/supabaseClient');
const { readNumber } = require('../utils/readNumber');
const { ShopError, fromDatabase } = require('../utils/shopError');

const LIMITS = { max: 100_000, isWhole: true };

/**
 * Saves a row of products or product_variants together with the stock a form sends. Without stockQuantity the stock stays.
 * stockWas is what the form showed when it was opened. When something was sold since then nothing is saved,
 * because that would put the sold items back on the shelf.
 */
const saveWithStock = async (table, id, values, { stockQuantity, stockWas }) => {
  const db = createAdminClient();
  const stock = stockQuantity === undefined ? undefined : readNumber(stockQuantity, 'The stock', LIMITS);
  const isGuarded = stock !== undefined && stockWas !== undefined && stockWas !== null;
  let query = db.from(table).update({ ...values, stock_quantity: stock }).eq('id', id);
  if (isGuarded) {
    const was = readNumber(stockWas, 'The old stock', { ...LIMITS, min: -LIMITS.max });
    // An empty stock is shown as 0.
    query = was === 0 ? query.or('stock_quantity.is.null,stock_quantity.eq.0') : query.eq('stock_quantity', was);
  }
  const { data, error } = await query.select().maybeSingle();
  if (error) throw fromDatabase(error);
  if (data || !isGuarded) return data;

  const { data: row, error: failed } = await db.from(table).select('stock_quantity').eq('id', id).maybeSingle();
  if (failed) throw fromDatabase(failed);
  if (!row) return null;
  throw new ShopError(
    `The stock changed while this form was open, probably by a sale. It is now ${row.stock_quantity ?? 0}. This stock was not saved. Open the form again to change it.`,
    { code: 'stock_changed' }
  );
};

module.exports = { saveWithStock };
