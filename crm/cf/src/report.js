// Evening report per product for the owner's bot (owner 2027-01-02): who wrote, who is thinking, orders, parcels, ads, profit, advice.
// tools/crm/goods.py asks for it every 15 minutes from 22:00 Almaty and marks it as sent. Advice only: nothing is switched off here.
const HOUR = 22, DAYS = 7, DAY_MS = 86400000, ALMATY_MS = 5 * 3600000;
// A product is judged by its ad orders of the last 7 days. ENOUGH = spend of three times the profit of one order: a product that breaks
// even shows no order at all at that spend in about 5 % of cases, so stopping it is rarely a mistake. Before that it is too early.
const ENOUGH = 3, GROW_ORDERS = 5, GROW_SHARE = 0.5;
const SOLD = ['paid', 'sent', 'done'];
// Owner 2027-01-02: «Оплачен» in Almaty means delivered, the order is closed; only parcels wait for «Отправлен». All orders up to this day are closed.
const PARCEL = ['Казпочта', 'СДЭК'], CLOSED_TO = '2027-01-02';

let H = null;
export function setup(helpers) { H = helpers; }

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const tg = (n) => (Math.round(n) < 0 ? '−' : '') + String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
const dayOf = (iso) => (iso ? new Date(Date.parse(iso) + ALMATY_MS).toISOString().slice(0, 10) : '');
const parse = (s) => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
const norm = (s) => String(s || '').trim().toLowerCase();
const ddmm = (d) => d.slice(8) + '.' + d.slice(5, 7);

// The cost model of the page «Прибыль» (public/promo.js orderCalc); test/report.test.js compares the two.
const perUnit = (f) => num(f.buy) + num(f.other) + (f.extras || []).reduce((t, x) => t + (x.per === 'unit' ? num(x.amount) : 0), 0);
const perParcel = (f) => num(f.ship) + num(f.pack) + (f.extras || []).reduce((t, x) => t + (x.per === 'parcel' ? num(x.amount) : 0), 0);
export function money(o, items, finance) {
  const rev = num(o.sum) + items.reduce((t, i) => t + num(i.sum), 0), f = finance[o.product_id];
  if (!f || items.some((i) => !finance[i.product_id])) return { rev, profit: null };
  const cost = num(o.qty) * perUnit(f) + perParcel(f) + rev * num(f.feePct) / 100 + items.reduce((t, i) => t + num(i.qty) * perUnit(finance[i.product_id]), 0);
  return { rev, profit: rev - cost };
}

// w = the last 7 days of one product: {ads, adOrders, adProfit}; one = profit of an order of one piece (used while there are no orders).
export function advice(w, one) {
  if (!w.ads) return '';
  if (w.adProfit === null || one === null) return 'не могу посчитать, впишите закупку и доставку в CRM («Прибыль и расходы»)';
  const each = w.adOrders ? w.adProfit / w.adOrders : one, left = w.adProfit - w.ads;
  if (each <= 0) return '🔴 убыток ещё до рекламы: проверьте цену и расходы';
  if (left > 0 && w.adOrders >= GROW_ORDERS && w.ads <= w.adProfit * GROW_SHARE) return '🟢 усиливать';
  if (left > 0) return '🟡 держать, реклама окупается';
  if (w.ads >= each * ENOUGH) return '🔴 отключать, реклама не окупается';
  return `⏳ рано судить, решать после расхода ${tg(each * ENOUGH)}`;
}

export async function build(env, today) {
  const from = new Date(Date.parse(today + 'T00:00:00Z') - (DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
  const start = new Date(Date.parse(from + 'T00:00:00Z') - ALMATY_MS).toISOString();
  const S = (sql, ...b) => env.DB.prepare(sql).bind(...b);
  const [products, fins, targets, orders, items, marks, spend, people] = (await env.DB.batch([
    S('SELECT id, name, price FROM products WHERE active = 1'),
    S('SELECT key, data FROM finance'),
    S('SELECT code, product_id, product_name FROM target_texts'),
    S("SELECT id, num, status, product_id, product_name, qty, sum, traffic, is_repeat, delivery, created_at FROM orders WHERE example = 0 AND status != 'cancel'"),
    S('SELECT order_id, product_id, qty, sum FROM order_items'),
    S("SELECT order_id, at, detail FROM audit WHERE action = 'status'"),
    S('SELECT c.product_id, s.date, s.amount_kzt, s.source FROM ad_spend s JOIN ad_campaigns c ON c.id = s.campaign_id WHERE s.date >= ? AND s.date <= ?', from, today),
    S('SELECT c.traffic, c.target_code, c.product_name, c.by_base, c.first_message_at, c.last_inbound_at, c.last_message_at, c.order_id, ' +
      "(SELECT d.order_json FROM agent_drafts d WHERE d.contact_id = c.id AND d.order_json != '' ORDER BY d.id DESC LIMIT 1) AS draft " +
      "FROM contacts c WHERE c.last_inbound_at != '' AND c.last_inbound_at >= ?", start)
  ])).map((r) => r.results || []);

  const finance = Object.fromEntries(fins.map((r) => [r.key, parse(r.data)]));
  const byId = new Map(products.map((p) => [p.id, p])), byName = new Map(products.map((p) => [norm(p.name), p.id]));
  const rows = new Map();
  const empty = () => ({ orders: 0, rev: 0, profit: 0, adOrders: 0, adProfit: 0, ads: 0, plan: false, leads: 0, sent: 0 });
  const row = (id) => {
    const k = byId.has(id) ? id : '';
    if (!rows.has(k)) rows.set(k, { id: k, name: k ? byId.get(k).name : 'Товар не определён', wrote: 0, waits: 0, thinks: 0, day: empty(), week: empty() });
    return rows.get(k);
  };
  products.forEach((p) => row(p.id));
  const add = (r, day, fn) => { if (day >= from && day <= today) fn(r.week); if (day === today) fn(r.day); };

  // the day an order became paid / sent comes from the change log, not from the date the card was made
  const paidOn = new Map(), sentOn = new Map();
  for (const m of marks) {
    const to = String(m.detail).split('-> ')[1], d = dayOf(m.at);
    if (SOLD.includes(to) && !(paidOn.get(m.order_id) <= d)) paidOn.set(m.order_id, d);
    if (to === 'sent' && !(sentOn.get(m.order_id) >= d)) sentOn.set(m.order_id, d);
  }
  const plus = (a, b) => (a === null || b === null ? null : a + b);
  for (const o of orders) {
    const r = row(o.product_id);
    if (!SOLD.includes(o.status)) continue;
    const m = money(o, items.filter((i) => i.order_id === o.id), finance), ad = o.traffic === 'target' && !o.is_repeat;
    add(r, paidOn.get(o.id) || dayOf(o.created_at), (x) => {
      x.orders++; x.rev += m.rev; x.profit = plus(x.profit, m.profit);
      if (ad) { x.adOrders++; x.adProfit = plus(x.adProfit, m.profit); }
    });
    if (o.status !== 'paid') add(r, sentOn.get(o.id) || '', (x) => { x.sent++; });
  }
  for (const s of spend) add(row(s.product_id), s.date, (x) => { x.ads += num(s.amount_kzt); if (s.source === 'auto' && num(s.amount_kzt)) x.plan = true; });

  const orderOf = new Map(orders.map((o) => [o.id, o]));
  for (const c of people) {
    const o = orderOf.get(c.order_id), t = targets.find((x) => c.target_code && norm(x.code) === norm(c.target_code));
    const id = [t && t.product_id, t && byName.get(norm(t.product_name)), byName.get(norm(c.product_name)), parse(c.draft).productId, o && o.product_id].find((x) => x && byId.has(x)) || '';
    const r = row(id), fresh = !c.by_base && c.traffic !== 'old';
    if (dayOf(c.last_inbound_at) === today) r.wrote++;
    if (fresh && c.traffic === 'target') add(r, dayOf(c.first_message_at), (x) => { x.leads++; });
    if (o && dayOf(o.created_at) >= from) continue;                    // has ordered
    if (c.last_message_at <= c.last_inbound_at) r.waits++;
    else if (fresh) r.thinks++;
  }
  const open = (st) => orders.filter((o) => o.status === st).sort((a, b) => a.num - b.num);
  return { today, from, rows: [...rows.values()], toShip: open('paid').filter((o) => PARCEL.includes(o.delivery)).map((o) => ({ num: o.num, day: paidOn.get(o.id) || dayOf(o.created_at) })).filter((o) => o.day > CLOSED_TO), toPay: open('pay').map((o) => o.num), finance, byId };
}

const list = (nums) => nums.slice(0, 10).map((n) => '№' + n).join(', ') + (nums.length > 10 ? ` и ещё ${nums.length - 10}` : '');
export function text(d) {
  const out = [`🛍 Товары за день, ${ddmm(d.today)}`], quiet = [];
  const live = (r) => r.wrote || r.waits || r.thinks || r.week.orders || r.week.sent || r.week.ads || r.week.leads;
  const profitLine = (x) => (x.profit === null ? 'не считаю, нет закупки и доставки в CRM' : tg(x.profit - x.ads));
  const order = (a, b) => (a.id ? 0 : 1) - (b.id ? 0 : 1) || b.week.ads - a.week.ads || b.week.rev - a.week.rev || a.name.localeCompare(b.name, 'ru');
  const shown = d.rows.filter((r) => { if (live(r)) return true; if (r.id) quiet.push(r.name); return false; }).sort(order);
  for (const r of shown.slice(0, 10)) {
    const x = r.day, w = r.week, L = ['', r.name.toUpperCase()];
    L.push(`• Написали: ${r.wrote}` + (x.leads ? `, новых с рекламы ${x.leads}` : ''));
    if (r.waits) L.push(`• Ждут нашего ответа: ${r.waits}`);
    if (r.thinks) L.push(`• Думают: ${r.thinks}`);
    if (r.id) {
      L.push(`• Заказы: ${x.orders}` + (x.orders ? ` на ${tg(x.rev)}` + (x.adOrders ? `, с рекламы ${x.adOrders}` : '') : '') + `, отправлено: ${x.sent}`);
      if (x.ads) L.push(`• Реклама: ${tg(x.ads)}` + (x.plan ? ' (по плану)' : '') + (x.leads ? `, обращение ${tg(x.ads / x.leads)}` : '') + (x.adOrders ? `, заказ ${tg(x.ads / x.adOrders)}` : ''));
      if (x.orders || x.ads) L.push(`• Прибыль: ${profitLine(x)}`);
      if (w.orders || w.ads) L.push(`За ${DAYS} дней: заказы ${w.orders} на ${tg(w.rev)}` + (w.ads ? `, реклама ${tg(w.ads)}` : '') + `, прибыль ${profitLine(w)}`);
      const f = d.finance[r.id], price = num(d.byId.get(r.id).price);
      const say = advice(w, f && price ? money({ sum: price, qty: 1, product_id: r.id }, [], d.finance).profit : null);
      if (say) L.push(`👉 ${say}`);
    }
    out.push(...L);
  }
  if (shown.length > 10) out.push('', `Ещё товаров: ${shown.length - 10}, смотрите в CRM.`);
  const sum = (k) => d.rows.reduce((t, r) => t + num(r.day[k]), 0), lost = d.rows.some((r) => r.day.profit === null);
  out.push('', 'ИТОГО ЗА ДЕНЬ', `Написали: ${d.rows.reduce((t, r) => t + r.wrote, 0)}, заказы: ${sum('orders')} на ${tg(sum('rev'))}, отправлено: ${sum('sent')}`);
  if (sum('orders') || sum('ads')) out.push(`Реклама: ${tg(sum('ads'))}, прибыль: ${tg(d.rows.reduce((t, r) => t + (r.day.profit === null ? 0 : r.day.profit) - r.day.ads, 0))}` + (lost ? ' (без товаров, где нет закупки)' : ''));
  const todo = [];
  if (d.toShip.length) todo.push(`📦 Оплачены, ждут отправки почтой: ${d.toShip.length} (${list(d.toShip.map((o) => o.num))}), самый старый от ${ddmm(d.toShip.reduce((m, o) => (o.day < m ? o.day : m), d.today))}`);
  if (d.toPay.length) todo.push(`💳 Ждут оплаты: ${d.toPay.length} (${list(d.toPay)})`);
  if (todo.length) out.push('', ...todo);
  if (quiet.length) out.push('', `Без движения ${DAYS} дней: ${quiet.slice(0, 10).join(', ')}`);
  return out.join('\n').slice(0, 4000);
}

// POST /api/hooks/goods-report: {} -> {day, text}; text is null before 22:00 and after the report was sent. {sent: day} marks it as sent.
export async function hook(env, b) {
  const t = new Date(Date.now() + ALMATY_MS), day = t.toISOString().slice(0, 10);
  if (t.getUTCHours() < HOUR) return H.json({ day, text: null });
  if (b.sent === day) {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('goods_told', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(day).run();
    return H.json({ day, text: null });
  }
  const told = await env.DB.prepare("SELECT value FROM settings WHERE key = 'goods_told'").first();
  if (told && told.value === day) return H.json({ day, text: null });
  await H.ensureAccrued(env);
  return H.json({ day, text: text(await build(env, day)) });
}
