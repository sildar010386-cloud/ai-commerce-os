// Reminders of the AI manager to clients who went silent, and «Оплата пришла». Every reminder passes the same rules as an answer.
import * as agent from './agent.js';
import * as media from './agent_media.js';

let H = null;
export function setup(helpers) { H = helpers; }

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, ALMATY_MS = 5 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const almatyHour = (ms) => new Date(ms + ALMATY_MS).getUTCHours();
const almatyDate = (ms) => iso(ms + ALMATY_MS).slice(0, 10);
const STEPS = [30 * MIN, 4 * HOUR, DAY, 3 * DAY];       // silence since our last message
const STEP_LABEL = ['30 минут', '4 часа', 'сутки', 'трое суток'];
const FROM_HOUR = 10, TO_HOUR = 21, REMIND_HOUR = 11;
const PER_RUN = 3, DAY_MAX = 60;                         // all chats together: many unasked messages get a WhatsApp number blocked
export const MAX_REMIND_DAYS = 62;

// The nearest moment when a reminder may go out.
export function daytime(ms) {
  const h = almatyHour(ms);
  if (h >= FROM_HOUR && h < TO_HOUR) return ms;
  const dayStart = Math.floor((ms + ALMATY_MS) / DAY) * DAY - ALMATY_MS;
  return dayStart + (h < FROM_HOUR ? 0 : DAY) + FROM_HOUR * HOUR;
}
const remindAt = (date) => Date.parse(date + 'T00:00:00Z') - ALMATY_MS + REMIND_HOUR * HOUR;
const isFuture = (date, now) => /^\d{4}-\d\d-\d\d$/.test(date) && date > almatyDate(now);

const REFUSED = /^\s*(?:нет|жоқ|жок)[\s.,!]*$|не\s*(?:нужн|надо|интерес|хочу|буду|пишите|звоните)|передумал|отмен|керек\s*емес|кажет\s*емес|алмаймын|стоп|тоқта/i;
const LATER = /пенси|зарплат|(?:^|\s)зп(?:\s|$)|аванс|зейнет|айлы[қк]|жалақы|позже|потом|позднее|через\s|недел|месяц|понедельник|вторник|сред[уы]|четверг|пятниц|суббот|воскресень|завтра|числ|күні|кей[іи]н|ертең|апта|напомн|ескерт|\d{1,2}\s*-?\s*(?:го|сінде|ші|сі|да|де)(?=\s|$|[.,!])/i;
export const refused = (text) => REFUSED.test(String(text || ''));
export const namesLater = (text) => LATER.test(String(text || ''));

// A new message of the client: the count of reminders starts again. A day the client named before stays.
export const onInboundStmt = (env, contactId) => env.DB.prepare('UPDATE contacts SET follow_n = 0, follow_at = ? WHERE id = ?').bind(iso(Date.now() + STEPS[0]), contactId);
export const stop = (env, contactId) => env.DB.prepare("UPDATE contacts SET follow_at = '', remind_on = '' WHERE id = ?").bind(contactId).run();
// The day the client named («после пенсии, 5 числа»): asked from the model apart from the answer, checked here.
export async function noteDate(env, cfg, contactId, pending) {
  if (!namesLater(pending)) return;
  const now = Date.now();
  const date = await agent.askDate(env, cfg, pending).catch(() => '');
  if (!isFuture(date, now) || remindAt(date) - now > MAX_REMIND_DAYS * DAY) return;
  await env.DB.prepare('UPDATE contacts SET remind_on = ?, follow_at = ? WHERE id = ?').bind(date, iso(remindAt(date)), contactId).run();
}

export const TAIL = (silence, paying, day) => 'Сейчас клиент молчит' + (day ? ', а сегодня день, который он сам назвал для заказа' : ` уже ${silence}`) + '. ' +
  (paying ? 'Ссылку на оплату мы отправили, оплаты пока не видно. ' : '') +
  'Напиши ОДНО напоминание: до 2 коротких предложений, по делу его последних слов, тепло, без давления и упрёков, на языке клиента, один лёгкий вопрос. ' +
  'Не повторяй прошлые напоминания слово в слово. Если напоминать неуместно (отказался, уже купил, ждёт ответа от нас), reply пустой. Верни JSON того же вида, action "none".';

// One look at a silent chat. Returns true when a reminder was prepared.
async function followChat(env, cfg, c) {
  const now = Date.now();
  const again = (ms) => env.DB.prepare('UPDATE contacts SET follow_at = ? WHERE id = ?').bind(iso(daytime(ms)), c.id).run();
  const msgs = await agent.history(env, c.id);
  const last = msgs[msgs.length - 1];
  if (!last) return false;
  const named = c.remind_on !== '', today = almatyDate(now);
  if (named && c.remind_on > today) { await again(remindAt(c.remind_on)); return false; }
  if (last.direction === 'in') {                          // we owe an answer, not the client
    if (now - Date.parse(last.ts) < DAY) await again(now + STEPS[0]);
    return false;
  }
  const silent = now - Date.parse(last.ts);
  if (!named && silent < STEPS[c.follow_n]) { await again(Date.parse(last.ts) + STEPS[c.follow_n]); return false; }
  if (await agent.openDraft(env, c.id)) return false;     // a suggestion is waiting for a person
  const facts = await agent.clientFacts(env, c, '');
  const said = msgs.filter((m) => m.direction === 'in').slice(-2).map((m) => agent.bodyOf(m)).join('\n');
  const stopped = facts.optOut || agent.needsPerson(said) || agent.isSensitive(said) || (!named && (refused(said) || ['paid', 'sent', 'done'].includes(facts.orderStatus)));
  if (stopped) { await stop(env, c.id); return false; }
  const paying = /К оплате:/.test(agent.bodyOf(last));
  const res = await agent.followText(env, cfg, msgs, facts, TAIL(STEP_LABEL[c.follow_n], paying, named));
  if (!res) { await stop(env, c.id); return false; }
  const n = named ? 3 : c.follow_n + 1;                   // after the named day only one more, in three days
  await env.DB.prepare('UPDATE contacts SET follow_n = ?, remind_on = ?, follow_at = ? WHERE id = ?')
    .bind(n, '', n < STEPS.length ? iso(daytime(now + STEPS[n])) : '', c.id).run();
  res.reason = named ? 'Клиент просил напомнить сегодня' : 'Клиент молчит ' + STEP_LABEL[c.follow_n];
  await agent.deliver(env, cfg, c, last.id, res, msgs, 'follow');
  return true;
}

// Called by the cron every 5 minutes.
export async function run(env) {
  const now = Date.now();
  if (daytime(now) !== now) return 0;
  const { results } = await env.DB.prepare("SELECT * FROM contacts WHERE follow_at != '' AND follow_at <= ? ORDER BY follow_at LIMIT 12").bind(iso(now)).all();
  if (!results || !results.length) return 0;
  const cfg = await agent.config(env);
  if (cfg.mode === 'off' || !cfg.followups || agent.quotaOut(cfg)) return 0;
  const made = await env.DB.prepare("SELECT COUNT(*) AS n FROM agent_drafts WHERE kind = 'follow' AND created_at >= ?").bind(agent.almatyDayStart(now)).first();
  let left = Math.min(PER_RUN, DAY_MAX - made.n), n = 0;
  for (const c of results) {
    if (left <= 0) break;
    const claim = await env.DB.prepare("UPDATE contacts SET follow_at = '' WHERE id = ? AND follow_at = ?").bind(c.id, c.follow_at).run();
    if (!claim.meta.changes) continue;
    try { if (await followChat(env, cfg, c)) { left--; n++; } }
    catch (e) {
      console.error('reminder failed');
      await env.DB.prepare("UPDATE contacts SET follow_at = ? WHERE id = ? AND follow_at = ''").bind(iso(daytime(now + HOUR)), c.id).run();
      break;                                               // the model does not answer: no use in asking it for the other chats
    }
  }
  return n;
}

/* ---------- «Оплата пришла» ---------- */
const THANKS = {
  ru: 'Оплату получили, спасибо! Заказ передали на упаковку. Как только отправим, пришлём трек-номер.',
  kk: 'Төлеміңізді алдық, рақмет! Тапсырысыңызды орауға бердік. Жіберген соң трек-нөмірін жазамыз.'
};
const CLOSED = ['paid', 'sent', 'done', 'cancel'];
// What the client of this chat has to pay for: the linked open order, else the last order the agent counted. null = nothing.
export async function payState(env, c) {
  const o = c.order_id ? await env.DB.prepare('SELECT id, num, sum, product_name, qty, status, created_at FROM orders WHERE id = ?').bind(c.order_id).first() : null;
  if (o && !CLOSED.includes(o.status)) return o.sum > 0 ? { sum: o.sum, product: o.product_name, qty: o.qty, orderId: o.id, num: o.num } : null;
  const d = await env.DB.prepare(
    "SELECT order_json, created_at FROM agent_drafts WHERE contact_id = ? AND order_json LIKE '%\"sum\":%' AND created_at > ? AND (action = 'pay' OR text LIKE '%= итого%') AND status IN ('sent', 'edited', 'auto') ORDER BY id DESC LIMIT 1"
  ).bind(c.id, iso(Date.now() - 30 * DAY)).first();
  if (!d || (o && o.created_at > d.created_at)) return null;
  let x = null;
  try { x = JSON.parse(d.order_json); } catch (e) { return null; }
  return x && x.sum > 0 && x.productId ? { sum: x.sum, product: x.product, qty: x.qty, orderId: null, order: x } : null;
}
export const payOut = (p) => (p ? { sum: p.sum, product: p.product, qty: p.qty, orderId: p.orderId } : null);

export async function markPaid(env, user, c) {
  const p = await payState(env, c);
  if (!p) H.fail(409, 'Не вижу заказа, который ждёт оплаты. Оформите заказ и поставьте «Оплачен» в нём.');
  let id = p.orderId, num = null;
  if (id) { await H.patchOrder(env, user, String(id), { status: 'paid' }); num = p.num; }
  else {
    const x = p.order;
    const row = await H.createOrder(env, user, {
      name: x.name || c.name || 'Клиент', phone: c.phone || '', city: x.city, address: x.address, productId: x.productId, qty: x.qty, sum: x.sum,
      delivery: x.delivery, source: 'WhatsApp', traffic: c.traffic === 'old' ? '' : c.traffic, targetCode: c.target_code, status: 'paid'
    });
    id = row.id; num = row.num;
    await env.DB.prepare('UPDATE contacts SET order_id = ? WHERE id = ?').bind(id, c.id).run();
  }
  await stop(env, c.id);
  const msgs = await agent.history(env, c.id);
  const lang = media.langOf(msgs.filter((m) => m.direction === 'in').slice(-6).map((m) => agent.bodyOf(m)).join(' '));
  let warning = '';
  try { await H.sendText(env, user, c.id, THANKS[lang]); } catch (e) { warning = 'Заказ оплачен, но сообщение клиенту не ушло: ' + (e.status ? e.message : 'ошибка отправки'); }
  return { ok: true, orderId: id, num, warning };
}
