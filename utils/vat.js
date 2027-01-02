const toCents = (amount) => Math.round(Number(amount || 0) * 100 + 1e-7);

/**
 * The VAT inside prices that already include it: total x rate / (100 + rate).
 * lines: [{ cents, rate }] after discount. Gives the VAT of each line and of each rate; the lines of a rate add up exactly.
 */
const includedVat = (lines) => {
  const groups = new Map();
  const ofLines = lines.map(({ cents, rate }) => {
    const group = groups.get(rate) || { gross: 0, vat: 0 };
    const gross = group.gross + cents;
    const vat = Math.round((gross * rate) / (100 + rate) + 1e-7);
    groups.set(rate, { gross, vat });
    return vat - group.vat;
  });
  return { ofLines, ofRates: new Map([...groups].sort(([a], [b]) => a - b).map(([rate, { vat }]) => [rate, vat])) };
};

/** What the invoice shows for each rate of a placed order: [{ rate, vat, net }]. Empty for orders from before prices included VAT. */
const vatOfOrder = (order, items) => {
  if (!order?.prices_include_vat) return [];
  const subtotal = toCents(order.subtotal);
  const kept = subtotal ? 1 - toCents(order.discount_amount) / subtotal : 0;
  const groups = new Map();
  for (const item of items || []) {
    const rate = Number(item.tax_percent || 0);
    const { gross = 0, vat = 0 } = groups.get(rate) || {};
    groups.set(rate, { gross: gross + toCents(item.total_price) * kept, vat: vat + toCents(item.vat_amount) });
  }
  return [...groups].sort(([a], [b]) => a - b).map(([rate, { gross, vat }]) => ({ rate, vat: vat / 100, net: (Math.round(gross) - vat) / 100 }));
};

module.exports = { includedVat, vatOfOrder };
