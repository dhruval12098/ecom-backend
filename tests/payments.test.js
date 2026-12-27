// Card payments against a local stand-in for Worldline. No real payment system is contacted.
const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const shop = require('./helpers/shop');
const {
  adminToken, api, checkout, db, emails, gateway, makeOld, one, openPage, pay, place, post, refund, runScheduler,
  send, setStatus, state, stock, sync, used
} = shop;

before(shop.start);
after(shop.stop);
beforeEach(shop.fill);

const pageCalls = () => gateway.state.calls.filter((c) => c.path === '/hostedcheckouts');
const refundCalls = () => gateway.state.calls.filter((c) => /\/refund$/.test(c.path));
const notes = async (order) => (await db.rows('order_status_history')).filter((h) => h.order_id === order.id).map((h) => h.note).join('\n');
const setRefunds = (payment, list) => {
  gateway.state.refunds[payment.id] = list.map(([statusCode, amount], i) => ({
    id: `r${i}`, statusOutput: { statusCode }, refundOutput: { amountOfMoney: { amount, currencyCode: 'EUR' } }
  }));
};

test('paid: the order is confirmed once, with one email', async () => {
  const order = await place();
  gateway.shopperPays(await openPage(order));
  await Promise.all([sync(order), sync(order), sync(order)]);
  const answer = await sync(order);
  assert.equal(await state(order), 'confirmed/paid');
  assert.equal(answer.json.status, 'paid');
  assert.deepEqual([await emails('order_confirmation'), await stock()], [1, 8]);
  assert.ok(!answer.text.includes('cardNumber'), 'card details stay at the server');
});

test('declined, or cancelled on the payment page: stock and coupon come back', async () => {
  for (const finish of [(page) => gateway.shopperPays(page, 'REJECTED'), gateway.shopperCancels]) {
    const order = await place({ coupon_code: 'TEN', total_amount: 21.58 });
    assert.deepEqual([await stock(), await used()], [8, 1]);
    finish(await openPage(order));
    await sync(order);
    await sync(order);
    assert.equal(await state(order), 'cancelled/failed');
    assert.deepEqual([await stock(), await used()], [10, 0]);
  }
  assert.equal(await emails('payment_failed'), 2);
});

test('a bank that is still deciding changes nothing', async () => {
  const order = await place();
  gateway.shopperPays(await openPage(order), 'AUTHORIZATION_REQUESTED');
  await sync(order);
  assert.equal(await state(order), 'pending/pending');
});

test('the amount and currency come from the order, never from the browser', async () => {
  const order = await place();
  await checkout(order, { amount: 0.01, currency: 'HUF', order: { id: order.id, total_amount: 0.01 } });
  assert.deepEqual(pageCalls()[0].body.order.amountOfMoney, { amount: 2370, currencyCode: 'EUR' });
});

for (const [name, change] of [
  ['another amount', { amount: 1 }], ['another currency', { currency: 'HUF' }], ['another order', { merchantReference: '999' }]
]) {
  test(`a payment with ${name} does not confirm the order and is shown to the shop`, async () => {
    const order = await place();
    Object.assign(gateway.shopperPays(await openPage(order)), change);
    await sync(order);
    await sync(order);
    assert.equal(await state(order), 'pending/review');
    assert.equal((await notes(order)).match(/does not match/g).length, 1);
    await makeOld(order, 48);
    await runScheduler();
    assert.equal(await state(order), 'pending/review');
  });
}

test('the payment of one order cannot pay another', async () => {
  const [a, b] = [await place(), await place()];
  const payment = await pay(a);
  await openPage(b);
  await shop.sql(`update payments set transaction_id = '${payment.hostedCheckoutId}' where order_id = ${b.id}`);
  await sync(b);
  assert.deepEqual([await state(a), await state(b)], ['confirmed/paid', 'pending/review']);
});

test('messages: a forged, unsigned, changed or wrong-key message is refused', async () => {
  const order = await place();
  const events = [gateway.webhookEvent(gateway.shopperPays(await openPage(order)))];
  assert.deepEqual([
    await send(events, { secret: 'wrong' }), await send(events, { secret: null }),
    await send(events, { change: (raw) => `${raw} ` }), await send(events, { key: 'other' })
  ], [401, 401, 401, 401]);
  assert.equal(await state(order), 'pending/pending');
});

test('messages: a real one confirms the order while the shopper is gone, as a list or alone', async () => {
  for (const wrap of [(event) => [event], (event) => event]) {
    const order = await place();
    const event = gateway.webhookEvent(gateway.shopperPays(await openPage(order)));
    assert.equal(await send(wrap(event)), 200);
    assert.equal(await send(wrap(event)), 200);
    await sync(order);
    assert.equal(await state(order), 'confirmed/paid');
  }
  assert.deepEqual([await emails('order_confirmation'), await stock()], [2, 6]);
});

test('messages: a declined card does not cancel the order while the shopper can try again', async () => {
  const order = await place();
  const page = await openPage(order);
  await send([gateway.webhookEvent(gateway.shopperPays(page, 'REJECTED'))]);
  assert.equal(await state(order), 'pending/pending');
  await send([gateway.webhookEvent(gateway.shopperPays(page))]);
  assert.equal(await state(order), 'confirmed/paid');
});

test('messages: old and late ones never undo a payment or a refund', async () => {
  const order = await place();
  const page = await openPage(order);
  const declined = gateway.webhookEvent(gateway.shopperPays(page, 'REJECTED'));
  const paid = gateway.webhookEvent(gateway.shopperPays(page));
  await send([paid]);
  await send([declined]);
  assert.equal(await state(order), 'confirmed/paid');
  await refund(order);
  const before = await state(order);
  await send([paid]);
  await send([declined]);
  assert.equal(await state(order), before);
});

test('messages: an unknown order is accepted, a problem at our side asks for a repeat', async () => {
  const order = await place();
  const payment = gateway.shopperPays(await openPage(order));
  assert.equal(await send([gateway.webhookEvent({ ...payment, merchantReference: '999' })]), 200);
  assert.equal(await send([{ type: 'token.created' }]), 200);
  await shop.sql('alter table payments rename to payments_away');
  const status = await send([gateway.webhookEvent(payment)]);
  await shop.sql('alter table payments_away rename to payments');
  assert.equal(status, 500);
  assert.equal(await send([gateway.webhookEvent(payment)]), 200);
  assert.equal(await state(order), 'confirmed/paid');
});

test('a second card after a declined one confirms the order', async () => {
  const order = await place();
  const page = await openPage(order);
  gateway.shopperPays(page, 'REJECTED');
  await sync(order);
  gateway.shopperPays(page);
  await sync(order);
  assert.equal(await state(order), 'confirmed/paid');
  assert.equal(await stock(), 8);
  assert.match(await notes(order), /check the stock/);
});

test('trying again after a declined payment holds the stock again', async () => {
  const order = await place({ coupon_code: 'TEN', total_amount: 21.58 });
  gateway.shopperPays(await openPage(order), 'REJECTED');
  await sync(order);
  assert.equal((await checkout(order)).status, 200);
  assert.deepEqual([await state(order), await stock(), await used()], ['pending/pending', 8, 1]);
  await pay(order);
  assert.equal(await state(order), 'confirmed/paid');
  assert.equal(pageCalls().length, 2);
});

test('trying again is refused before payment when the goods are gone', async () => {
  const last = { items: [{ product_id: 2, quantity: 1 }], total_amount: 96.8 };
  const order = await place(last);
  gateway.shopperPays(await openPage(order), 'REJECTED');
  await sync(order);
  await place(last);
  const { status, json } = await checkout(order);
  assert.deepEqual([status, json.code], [409, 'stock']);
  assert.equal(await state(order), 'cancelled/failed');
});

test('two tabs share one payment page', async () => {
  const order = await place();
  const pages = await Promise.all([checkout(order), checkout(order), checkout(order)]);
  pages.push(await checkout(order));
  assert.equal(new Set(pages.map((p) => p.json.data.hostedCheckoutId)).size, 1);
});

test('a paid, cash, cancelled or old order cannot open a payment page', async () => {
  const [paid, cod, stopped, old] = [await place(), await place({ payment: { method: 'cod' } }), await place(), await place()];
  await pay(paid);
  await setStatus(stopped, 'Cancelled');
  await makeOld(old, 30);
  const before = pageCalls().length;
  for (const order of [paid, cod, stopped, old]) assert.equal((await checkout(order)).status, 409);
  assert.equal(pageCalls().length, before);
});

test('a second payment for one order is shown to the shop', async () => {
  const order = await place();
  const first = await pay(order);
  const second = gateway.shopperPays(first.hostedCheckoutId);
  await send([gateway.webhookEvent(second)]);
  await send([gateway.webhookEvent(second)]);
  assert.equal(await state(order), 'confirmed/paid');
  assert.equal((await one('payments', order.id, 'order_id')).worldline_payment_id, first.id);
  assert.equal((await notes(order)).split(`(${second.id})`).length, 2);
});

test('a payment after the shop cancelled the order does not reopen it', async () => {
  const order = await place();
  const page = await openPage(order);
  await setStatus(order, 'Cancelled');
  await sync(order);
  await send([gateway.webhookEvent(gateway.shopperPays(page))]);
  assert.equal(await state(order), 'cancelled/paid');
  assert.match(await notes(order), /after this order was cancelled/);
  assert.equal(await stock(), 10);
  assert.equal((await refund(order)).status, 200);
});

test('a delivered order stays delivered when the old payment page is opened again', async () => {
  const order = await place();
  await pay(order);
  await setStatus(order, 'Delivered');
  await sync(order);
  await checkout(order);
  assert.equal(await state(order), 'delivered/paid');
});

test('a payment is found after Worldline forgot the payment page', async () => {
  const order = await place();
  const page = await openPage(order);
  gateway.shopperPays(page, 'REJECTED');
  gateway.shopperPays(page);
  delete gateway.state.checkouts[page];
  await sync(order);
  assert.equal(await state(order), 'confirmed/paid');
});

test('unpaid card orders are released; cash, paid, new and undecided ones are kept', async () => {
  const orders = {};
  for (const name of ['neverOpened', 'opened', 'paidAway', 'undecided', 'fresh']) orders[name] = await place({ items: [{ product_id: 1, quantity: 1 }], total_amount: 13.1 });
  orders.cash = await place({ items: [{ product_id: 1, quantity: 1 }], total_amount: 13.1, payment: { method: 'cod' } });
  await openPage(orders.opened);
  gateway.shopperPays(await openPage(orders.paidAway));
  gateway.shopperPays(await openPage(orders.undecided), 'CAPTURE_REQUESTED');
  for (const [name, order] of Object.entries(orders)) if (name !== 'fresh') await makeOld(order, 2);
  assert.equal((await runScheduler()).json.data.expired_orders, 2);
  const result = {};
  for (const [name, order] of Object.entries(orders)) result[name] = await state(order);
  assert.deepEqual(result, {
    neverOpened: 'cancelled/expired', opened: 'cancelled/expired', paidAway: 'confirmed/paid',
    undecided: 'pending/pending', fresh: 'pending/pending', cash: 'pending/pending'
  });
  assert.equal(await stock(), 6);
});

test('an unpaid old order does not keep the last item from a new buyer', async () => {
  const last = { items: [{ product_id: 2, quantity: 1 }], total_amount: 96.8 };
  const first = await place(last);
  assert.equal((await post(last)).json.code, 'stock');
  await makeOld(first, 2);
  assert.equal((await post(last)).status, 201);
  assert.equal(await state(first), 'cancelled/expired');
});

test('nothing is released while Worldline does not answer', async () => {
  const order = await place();
  await openPage(order);
  await makeOld(order, 2);
  gateway.state.broken = true;
  await runScheduler();
  gateway.state.broken = false;
  assert.equal(await state(order), 'pending/pending');
});

test('refund: sent once with a key, waits for the bank, then finishes', async () => {
  const order = await place();
  const payment = await pay(order);
  const answers = await Promise.all([refund(order), refund(order), refund(order)]);
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409, 409]);
  assert.equal((await refund(order)).status, 409);
  assert.equal(refundCalls().length, 1);
  assert.deepEqual([refundCalls()[0].body.amountOfMoney.amount, Boolean(refundCalls()[0].idempotenceKey)], [2370, true]);
  assert.equal(await state(order), 'cancelled/refund_pending');
  setRefunds(payment, [[8, 2370]]);
  await sync(order);
  assert.equal(await state(order), 'cancelled/refunded');
  assert.equal((await one('payments', order.id, 'order_id')).refunded_amount, 23.7);
  assert.deepEqual([await emails('order_refund'), await stock()], [1, 10]);
});

test('refund: only for an admin and only for a paid order', async () => {
  const order = await place();
  assert.equal((await api('POST', '/api/worldline/refund', { orderToken: order.pass, body: { orderId: order.id } })).status, 401);
  assert.equal((await refund(order)).status, 409);
  assert.equal(refundCalls().length, 0);
});

test('refund: a part paid back in the portal keeps the order, the rest can still be refunded', async () => {
  const order = await place();
  const payment = await pay(order);
  setRefunds(payment, [[8, 1000]]);
  await sync(order);
  await sync(order);
  assert.equal(await state(order), 'confirmed/partially_refunded');
  assert.equal((await notes(order)).match(/Partly refunded/g).length, 1);
  await refund(order);
  assert.equal(refundCalls()[0].body.amountOfMoney.amount, 1370);
  assert.equal(await state(order), 'cancelled/refund_pending');
});

test('refund: refused at once keeps the payment, refused later by the bank is shown', async () => {
  const [order, late] = [await place(), await place()];
  const payment = await pay(order);
  payment.amount = 2370;
  gateway.state.refuseRefunds = true;
  assert.equal((await refund(order)).status, 422);
  gateway.state.refuseRefunds = false;
  assert.equal(await state(order), 'confirmed/paid');

  const second = await pay(late);
  await refund(late);
  setRefunds(second, [[83, 2370]]);
  await sync(late);
  assert.equal(await state(late), 'cancelled/paid');
  assert.match(await notes(late), /bank refused the refund/);
});

test('refund: without an answer it stays locked for two minutes, then the same key is used', async () => {
  const order = await place();
  await pay(order);
  gateway.state.brokenRefunds = true;
  assert.equal((await refund(order)).status, 502);
  gateway.state.brokenRefunds = false;
  assert.equal((await refund(order)).status, 409);
  await sync(order);
  assert.equal(await state(order), 'confirmed/refund_started');
  await shop.sql("update payments set refund_started_at = now() - interval '3 minutes'");
  assert.equal((await refund(order)).status, 200);
  assert.equal(new Set(refundCalls().map((c) => c.idempotenceKey)).size, 1);
});

test('the scheduler sends each email once', async () => {
  await shop.sql("update store_settings set smtp_host = 'mail.test', smtp_port = 465, smtp_email = 'shop@mail.test', smtp_password = 'x'");
  const order = await place();
  gateway.shopperPays(await openPage(order), 'REJECTED');
  await sync(order);
  shop.mails.length = 0;
  await Promise.all([runScheduler(), runScheduler()]);
  const jobs = await db.rows('email_jobs');
  assert.deepEqual([...new Set(jobs.map((j) => j.status))], ['sent']);
  assert.equal(shop.mails.length, jobs.length);
});
