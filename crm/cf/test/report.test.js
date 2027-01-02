// Evening report per product. Run: node --test test/report.test.js (the Worker part is skipped without miniflare)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness.js');
const P = require('../public/promo.js');
const load = () => import('data:text/javascript;base64,' + Buffer.from(require('fs').readFileSync(require('path').join(__dirname, '../src/report.js'), 'utf8')).toString('base64'));

test('report: the money of an order is the same as on the page «Прибыль»', async () => {
  const { money } = await load();
  const finance = { a: { buy: 2500, ship: 1500, pack: 100, feePct: 3, other: 50, extras: [{ per: 'unit', amount: 20 }, { per: 'parcel', amount: 70 }] }, b: { buy: 900, ship: 999, pack: 9, feePct: 50, other: 10 } };
  for (const [qty, sum, items] of [[1, 11990, []], [3, 23980, []], [2, 9990, [{ product_id: 'b', qty: 2, sum: 5000 }]]]) {
    const r = P.orderCalc({ productId: 'a', qty, sum, items: items.map((i) => ({ productId: i.product_id, qty: i.qty, sum: i.sum })) }, finance);
    const m = money({ product_id: 'a', qty, sum }, items, finance);
    assert.equal(m.rev, r.rev);
    assert.ok(Math.abs(m.profit - (r.rev - r.cost)) < 0.01);
  }
  assert.equal(money({ product_id: 'x', qty: 1, sum: 100 }, [], finance).profit, null);
});

test('report: advice', async () => {
  const { advice } = await load();
  const w = (ads, adOrders, adProfit) => advice({ ads, adOrders, adProfit }, 8000);
  assert.equal(w(0, 3, 9000), '');
  assert.match(w(20000, 6, 48000), /усиливать/);
  assert.match(w(20000, 4, 48000), /держать/);                  // too few orders to grow
  assert.match(w(30000, 6, 48000), /держать/);                  // ads eat more than half
  assert.match(w(23000, 0, 0), /рано судить.*24 000 ₸/);
  assert.match(w(24000, 0, 0), /отключать/);
  assert.match(w(30000, 2, 16000), /отключать/);
  assert.match(w(20000, 2, 16000), /рано/);
  assert.match(w(20000, 2, -100), /убыток ещё до рекламы/);
  assert.match(w(20000, 2, null), /впишите закупку/);
  assert.match(advice({ ads: 20000, adOrders: 0, adProfit: 0 }, null), /впишите закупку/);
});

test('report: a day in the shop', { skip: H.skip }, async () => {
  const h = await H.start();
  try {
    const a = h.admin, due = async (b) => { const r = await h.hook('/api/hooks/goods-report', b || {}); assert.equal(r.status, 200); return r.data; };
    assert.equal((await a('POST', '/api/hooks/goods-report', {})).status, 401);
    const add = async (name, price) => (await a('POST', '/api/products', { name, price, stock: 50 })).data.id;
    const cream = await add('Крем', 9990), lamp = await add('Лампа', 5000), idle = await add('Швабра', 4000);
    assert.equal((await a('PUT', '/api/finance/' + cream, { buy: 1000, ship: 1500, pack: 100 })).status, 200);
    await a('POST', '/api/targets', { code: 'K1', productId: cream, productName: 'Крем', text: 'Здравствуйте! Интересует крем K1' });
    const day = H.almaty(12) + 86400000 * 3, iso = (ms) => new Date(ms).toISOString(), almatyDay = iso(day + 5 * 3600000).slice(0, 10);
    await h.at(day);
    assert.equal((await a('POST', '/api/ads/campaigns', { productId: cream, currency: 'KZT', dailyAmount: 10000, startDate: almatyDay })).status, 201);
    for (const n of [1, 2, 3]) await h.event(H.phone(n), 'Здравствуйте! Интересует крем K1');
    await h.event(H.phone(9), 'Привет');
    await h.q("UPDATE contacts SET traffic = 'target', target_code = 'K1' WHERE phone != ?", H.phone(9));
    // client 2 was answered and keeps silent; client 3 ordered
    await h.q('UPDATE contacts SET last_message_at = ? WHERE phone = ?', iso(day + 60000), H.phone(2));
    const order = async (b) => { const r = await a('POST', '/api/orders', Object.assign({ name: 'Тест', phone: H.phone(3), city: 'Астана' }, b)); assert.equal(r.status, 201); return r.data.id; };
    const won = await order({ productId: cream, qty: 2, sum: 9990, traffic: 'target', status: 'new', delivery: 'Казпочта' });
    assert.equal((await a('PATCH', '/api/orders/' + won, { status: 'paid' })).status, 200);
    await h.q('UPDATE contacts SET order_id = ? WHERE phone = ?', won, H.phone(3));
    await order({ productId: lamp, qty: 1, sum: 5000, status: 'paid', delivery: 'Курьер' });
    assert.equal((await due()).text, null);                                          // noon

    await h.at(H.almaty(22, 5) + 86400000 * 3);
    const r = await due();
    assert.equal(r.day, almatyDay);
    const t = r.text, dm = almatyDay.slice(8) + '.' + almatyDay.slice(5, 7);
    const block = (n) => t.split('\n\n').find((x) => x.startsWith(n));
    assert.ok(t.startsWith('🛍 Товары за день, ' + dm));
    assert.equal(block('КРЕМ'), 'КРЕМ\n• Написали: 3, новых с рекламы 3\n• Ждут нашего ответа: 1\n• Думают: 1\n• Заказы: 1 на 9 990 ₸, с рекламы 1, отправлено: 0\n' +
      '• Реклама: 10 000 ₸ (по плану), обращение 3 333 ₸, заказ 10 000 ₸\n• Прибыль: −3 610 ₸\nЗа 7 дней: заказы 1 на 9 990 ₸, реклама 10 000 ₸, прибыль −3 610 ₸\n👉 ⏳ рано судить, решать после расхода 19 170 ₸');
    assert.match(block('ЛАМПА'), /Заказы: 1 на 5 000 ₸, отправлено: 0\n• Прибыль: не считаю/);
    assert.match(block('ТОВАР НЕ ОПРЕДЕЛЁН'), /^.*\n• Написали: 1\n• Ждут нашего ответа: 1$/);
    assert.equal(block('ИТОГО'), 'ИТОГО ЗА ДЕНЬ\nНаписали: 4, заказы: 2 на 14 990 ₸, отправлено: 0\nРеклама: 10 000 ₸, прибыль: −3 610 ₸ (без товаров, где нет закупки)');
    assert.match(t, /Оплачены, ждут отправки почтой: 1 \(№\d+\), самый старый/);
    assert.match(t, /Без движения 7 дней: Швабра$/);
    assert.ok(!/7701|Тест/.test(t), 'no client data');
    assert.ok((await due()).text);                                                   // not delivered: asked again
    await due({ sent: r.day });
    assert.equal((await due()).text, null);

    // next evening: the parcel left today, the order belongs to yesterday
    await h.at(H.almaty(15) + 86400000 * 4);
    assert.equal((await a('PATCH', '/api/orders/' + won, { status: 'sent', delivery: 'Казпочта', track: 'RR000000001KZ' })).status, 200);
    await h.at(H.almaty(22, 20) + 86400000 * 4);
    const n = (await due()).text;
    assert.match(n, /КРЕМ\n• Написали: 0\n• Ждут нашего ответа: 1\n• Думают: 1\n• Заказы: 0, отправлено: 1\n/);
    assert.match(n, /За 7 дней: заказы 1 на 9 990 ₸, реклама 20 000 ₸, прибыль −13 610 ₸\n👉 🔴 отключать/);
  } finally { await h.mf.dispose(); }
});
