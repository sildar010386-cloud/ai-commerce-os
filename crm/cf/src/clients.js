// «Клиентская база»: the list of clients and its import. Sending in batches is further down in this file.
// The owner presses a button for every batch; nothing is ever sent without a press. Phones, names and texts are never logged.
// `H` holds the helpers of worker.js (set once by setup), so this file does not import the Worker.

import { isBlockedProduct, blockedReason, productGate, medicalClaim, warrantyClaim } from './agent.js';

let H = null;
export function setup(helpers) { H = helpers; }

export const iso = (ms) => new Date(ms).toISOString();
const ALMATY_MS = 5 * 3600000;
export const almatyDayStart = (ms) => iso(Math.floor((ms + ALMATY_MS) / 86400000) * 86400000 - ALMATY_MS);
export const almatyHour = (ms) => new Date(ms + ALMATY_MS).getUTCHours();

/* ---------- normalisation ---------- */
// '' = not a usable phone number.
export function normPhone(v) {
  const s = String(v == null ? '' : v).trim();
  if (/\de\+?\d/i.test(s)) return '';                 // a spreadsheet turned the number into 7.7E+10: digits are lost
  let d = s.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  else if (d.length === 10 && d[0] === '7') d = '7' + d;
  // «8 7..» with a digit too many is a typo, not a foreign number
  if (d.length < 11 || d.length > 15 || (d[0] === '7' && d.length !== 11) || d.startsWith('87')) return '';
  return d;
}
function cleanDay(v) {
  const s = String(v == null ? '' : v).trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return day(m[1], m[2], m[3]);
  if ((m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/))) return day(m[3].length === 2 ? '20' + m[3] : m[3], m[2], m[1]);
  if (/^\d{5}(\.\d+)?$/.test(s)) {                      // Excel serial date
    const n = Math.floor(Number(s));
    if (n > 30000 && n < 60000) return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  }
  return '';
}
function day(y, mo, d) {
  const s = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = Date.parse(s + 'T00:00:00Z');
  return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === s ? s : '';
}
const cut = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const searchText = (r) => [r.name, r.city, r.product].join(' ').toLowerCase();
function cleanRow(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    phone: normPhone(r.phone), name: cut(r.name, 100), city: cut(r.city, 100), product: cut(r.product, 200),
    bought: r.bought === true || r.bought === 1 || r.bought === '1' ? 1 : 0, last_order_at: cleanDay(r.date || r.lastOrderAt),
    note: cut(r.note, 300), number_id: Number.isInteger(r.numberId) ? r.numberId : null, contact_id: Number.isInteger(r.contactId) ? r.contactId : null
  };
}
function mergeRow(a, b) {   // a wins; b only fills what a lacks
  return {
    phone: a.phone, name: a.name || b.name, city: a.city || b.city, product: a.product || b.product, note: a.note || b.note,
    bought: a.bought || b.bought ? 1 : 0, last_order_at: (a.last_order_at || '') > (b.last_order_at || '') ? a.last_order_at : (b.last_order_at || ''),
    number_id: a.number_id != null ? a.number_id : b.number_id, contact_id: a.contact_id != null ? a.contact_id : b.contact_id
  };
}
const MERGE_KEYS = ['name', 'city', 'product', 'note', 'bought', 'last_order_at', 'number_id', 'contact_id'];

// Phone-book contacts are mixed with private ones: only mobile numbers of Kazakhstan (Russian +7 9.. when asked) are taken.
// Mobile codes of Kazakhstan are 700-709, 747, 750-751, 760-764, 771, 775-778; 71x-72x are city numbers.
export const phonebookNumber = (phone, russia) => /^77(0\d|47|5[01]|6[0-4]|7[15-8])\d{7}$/.test(phone) || (!!russia && /^79\d{9}$/.test(phone));
// Phones of the list that already are clients: they wrote to us (a chat we did not open ourselves) or have an order.
async function knownClients(env, phones) {
  const known = new Set();
  for (let i = 0; i < phones.length; i += 90) {
    const part = phones.slice(i, i + 90);
    const { results } = await env.DB.prepare(
      `SELECT ext_id FROM contacts WHERE channel = 'whatsapp' AND by_base = 0 AND ext_id IN (${part.map(() => '?').join(',')})`
    ).bind(...part).all();
    for (const r of results || []) known.add(r.ext_id);
  }
  const { results } = await env.DB.prepare("SELECT phone FROM orders WHERE example = 0 AND phone != ''").all();
  const ordered = new Set((results || []).map((o) => String(o.phone).replace(/\D/g, '').slice(-10)));
  for (const p of phones) if (ordered.has(p.slice(-10))) known.add(p);
  return known;
}

// Writes a chunk (<= 200 rows). A row merges into an existing phone: data is never cleared, opt_out is never touched,
// bought only goes 0 -> 1. A better source (sheet, chat, order) replaces what the phone book said and makes the contact a client;
// «Не клиент» set by the owner stays. Idempotent: the same chunk again changes nothing.
async function upsertClients(env, rawRows, source, { russia = false } = {}) {
  const out = { added: 0, updated: 0, bad: 0, duplicates: 0, skipped: 0 };
  const book = source === 'phonebook';
  const byPhone = new Map();
  for (const raw of rawRows) {
    const r = cleanRow(raw);
    if (!r.phone) { out.bad++; continue; }
    if (book && !phonebookNumber(r.phone, russia)) { out.skipped++; continue; }
    const had = byPhone.get(r.phone);
    if (had) { out.duplicates++; byPhone.set(r.phone, mergeRow(had, r)); } else byPhone.set(r.phone, r);
  }
  const phones = [...byPhone.keys()];
  if (!phones.length) return out;
  const old = new Map();
  for (let i = 0; i < phones.length; i += 90) {
    const part = phones.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT * FROM base_clients WHERE phone IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const r of results || []) old.set(r.phone, r);
  }
  const known = book ? await knownClients(env, phones) : null;
  const ts = iso(Date.now()), stmts = [];
  for (const phone of phones) {
    const r = byPhone.get(phone), cur = old.get(phone);
    if (!cur) {
      out.added++;
      stmts.push(env.DB.prepare(
        'INSERT INTO base_clients (phone, name, city, product, bought, last_order_at, note, search_text, source, is_client, number_id, contact_id, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(phone) DO NOTHING'
      ).bind(phone, r.name, r.city, r.product, r.bought, r.last_order_at, r.note, searchText(r), source, book && !known.has(phone) ? 0 : 1, r.number_id, r.contact_id, ts, ts));
      continue;
    }
    const upgrade = !book && cur.source === 'phonebook';
    const m = upgrade ? mergeRow(r, cur) : mergeRow(cur, r);
    const src = upgrade ? source : cur.source;
    const isClient = cur.is_client === 0 && (!book || known.has(phone)) ? 1 : cur.is_client;
    if (src === cur.source && isClient === cur.is_client && MERGE_KEYS.every((k) => (m[k] ?? null) === (cur[k] ?? null))) { out.duplicates++; continue; }
    out.updated++;
    stmts.push(env.DB.prepare(
      'UPDATE base_clients SET name = ?, city = ?, product = ?, note = ?, bought = MAX(bought, ?), last_order_at = ?, number_id = ?, contact_id = ?, search_text = ?, source = ?, is_client = ?, updated_at = ? WHERE id = ?'
    ).bind(m.name, m.city, m.product, m.note, m.bought, m.last_order_at, m.number_id, m.contact_id, searchText(m), src, isClient, ts, cur.id));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return out;
}

async function importRows(env, user, b) {
  if (!Array.isArray(b.rows) || !b.rows.length) H.fail(400, 'Нет строк для загрузки');
  if (b.rows.length > 200) H.fail(413, 'Не больше 200 строк за раз');
  // «С какого телефона эти клиенты»: they are written to from the number they know
  const numberId = Number(b.numberId) || 0;
  if (numberId && !(await numberById(env, numberId))) H.fail(400, 'Номер не найден');
  const rows = numberId ? b.rows.map((r) => Object.assign({}, r, { numberId })) : b.rows;
  const out = await upsertClients(env, rows, b.source === 'phonebook' ? 'phonebook' : 'import', { russia: b.russia === true });
  await H.auditStmt(env, user.email, 'base-import', null, null, `+${out.added} ~${out.updated} bad ${out.bad} skip ${out.skipped}`).run();
  return H.json(Object.assign({ ok: true }, out));
}

// «Добавить из чатов и заказов CRM», in chunks: {stage: 'chats' | 'orders', after: <last id>}; next = null when finished.
async function fromCrm(env, user, b) {
  const stage = b.stage === 'orders' ? 'orders' : 'chats';
  const after = Number.isInteger(b.after) && b.after > 0 ? b.after : 0;
  let rows, seen, last = after;
  if (stage === 'chats') {
    const { results } = await env.DB.prepare(
      "SELECT c.id, c.ext_id, c.name, c.product_name, c.number_id FROM contacts c WHERE c.id > ? AND c.channel = 'whatsapp' AND c.id_kind = 'pn' " +
      'AND c.by_base = 0 AND c.ext_id NOT IN (SELECT phone FROM wa_numbers) ORDER BY c.id LIMIT 200'
    ).bind(after).all();
    seen = (results || []).length;
    rows = (results || []).map((c) => { last = c.id; return { phone: c.ext_id, name: c.name, product: c.product_name, numberId: c.number_id, contactId: c.id }; });
  } else {
    const { results } = await env.DB.prepare(
      'SELECT id, name, phone, city, product_name, status, created_at FROM orders WHERE id > ? AND example = 0 ORDER BY id LIMIT 200'
    ).bind(after).all();
    seen = (results || []).length;
    rows = (results || []).map((o) => {
      last = o.id;
      const bought = ['paid', 'sent', 'done'].includes(o.status);
      return { phone: o.phone, name: o.name, city: o.city, product: o.product_name, bought, date: bought ? o.created_at.slice(0, 10) : '' };
    });
  }
  const out = rows.length ? await upsertClients(env, rows, stage) : { added: 0, updated: 0, bad: 0, duplicates: 0, skipped: 0 };
  const next = seen === 200 ? { stage, after: last } : stage === 'chats' ? { stage: 'orders', after: 0 } : null;
  if (!next) await H.auditStmt(env, user.email, 'base-from-crm', null, null, '').run();
  return H.json(Object.assign({ ok: true, next }, out));
}

/* ---------- list ---------- */
const STATUS_LIST = ['new', 'queued', 'sent', 'replied', 'ordered', 'failed'];
export function cleanFilter(f) {
  const x = f && typeof f === 'object' ? f : {};
  const older = Math.floor(Number(x.olderMonths));
  return {
    bought: x.bought === 'yes' || x.bought === 'no' ? x.bought : '',
    product: cut(x.product, 200),
    status: STATUS_LIST.includes(x.status) ? x.status : '',
    client: ['yes', 'unknown', 'no'].includes(x.client) ? x.client : '',
    olderMonths: older > 0 && older <= 120 ? older : 0
  };
}
export function filterSql(env, f, where, binds) {
  if (f.bought) where.push(`b.bought = ${f.bought === 'yes' ? 1 : 0}`);
  // a word is enough: «ботокс» finds «Ботокс-крем» (search_text is lower-cased, SQLite LIKE is not case-blind for Cyrillic)
  if (f.product) { where.push("(b.product = ? OR (b.product != '' AND b.search_text LIKE ? ESCAPE '\\'))"); binds.push(f.product, '%' + f.product.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%'); }
  if (f.status) { where.push('b.status = ?'); binds.push(f.status); }
  if (f.client) where.push(`b.is_client = ${{ yes: 1, unknown: 0, no: -1 }[f.client]}`);
  if (f.olderMonths) {
    const d = new Date(Date.now());
    d.setUTCMonth(d.getUTCMonth() - f.olderMonths);
    where.push("b.last_order_at != '' AND b.last_order_at < ?"); binds.push(d.toISOString().slice(0, 10));
  }
}
function clientOut(r) {
  return {
    id: r.id, phone: r.phone, name: r.name, city: r.city, product: r.product, bought: !!r.bought, lastOrderAt: r.last_order_at, note: r.note,
    source: r.source, isClient: r.is_client, status: r.status, optOut: !!r.opt_out, lastSentAt: r.last_sent_at, sends: r.sends, lastReplyAt: r.last_reply_at, chatId: r.chat_id || null
  };
}
const PAGE = 50;
// WHERE of the list: the filters plus the search box. Also used by «Отметить все найденные».
function listWhere(env, p) {
  const where = [], binds = [];
  filterSql(env, cleanFilter(p), where, binds);
  if (p.optout === '1') where.push('b.opt_out = 1');
  const s = String(p.q || '').trim().toLowerCase().slice(0, 100);
  if (s) {
    const like = '%' + s.replace(/[\\%_]/g, '\\$&') + '%';
    let digits = s.replace(/\D/g, '');
    if ((digits.length === 11 && digits[0] === '8') || digits.startsWith('87')) digits = '7' + digits.slice(1);
    const byPhone = digits.length >= 3 && /^[\d\s()+-]+$/.test(s);
    where.push(byPhone ? "(b.search_text LIKE ? ESCAPE '\\' OR b.phone LIKE ?)" : "b.search_text LIKE ? ESCAPE '\\'");
    binds.push(like);
    if (byPhone) binds.push('%' + digits + '%');
  }
  return { w: where.length ? ' WHERE ' + where.join(' AND ') : '', binds };
}
// «Это клиенты» / «Не клиенты» for ticked rows, or for everything the search shows.
async function markClients(env, user, b) {
  if (typeof b.client !== 'boolean') H.fail(400, 'Нечего менять');
  const value = b.client ? 1 : -1, ts = iso(Date.now());
  let r;
  if (Array.isArray(b.ids)) {
    const ids = b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!ids.length || ids.length > 90) H.fail(400, 'Отметьте от 1 до 90 строк');
    r = await env.DB.prepare(`UPDATE base_clients SET is_client = ${value}, updated_at = ? WHERE id IN (${ids.map(() => '?').join(',')})`).bind(ts, ...ids).run();
  } else {
    const { w, binds } = listWhere(env, b.all && typeof b.all === 'object' ? b.all : {});
    if (!w) H.fail(400, 'Сначала сузьте список поиском или фильтром');
    r = await env.DB.prepare(`UPDATE base_clients SET is_client = ${value}, updated_at = ? WHERE id IN (SELECT b.id FROM base_clients b${w} LIMIT 5000)`).bind(ts, ...binds).run();
  }
  if (!b.client) {
    const { results } = await env.DB.prepare("SELECT DISTINCT s.client_id AS id FROM base_sends s JOIN base_clients b ON b.id = s.client_id WHERE s.status = 'queued' AND b.is_client = -1 LIMIT 10").all();
    for (const x of results || []) await cancelQueued(env, { clientId: x.id });
  }
  await H.auditStmt(env, user.email, 'base-mark', null, null, `${value} x${r.meta.changes}`).run();
  return H.json({ ok: true, changed: r.meta.changes });
}
async function listClients(env, url) {
  const q = url.searchParams;
  const { w, binds } = listWhere(env, Object.fromEntries(q));
  const page = Math.max(0, Math.floor(Number(q.get('page')) || 0));
  const [rows, found, totals, products] = await Promise.all([
    env.DB.prepare(
      "SELECT b.*, (SELECT c.id FROM contacts c WHERE c.channel = 'whatsapp' AND c.ext_id = b.phone) AS chat_id FROM base_clients b" + w +
      ` ORDER BY b.id DESC LIMIT ${PAGE} OFFSET ${page * PAGE}`
    ).bind(...binds).all(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM base_clients b' + w).bind(...binds).first(),
    env.DB.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(bought), 0) AS bought, COALESCE(SUM(opt_out), 0) AS optout, COALESCE(SUM(is_client = 0), 0) AS unknown FROM base_clients').first(),
    env.DB.prepare("SELECT product AS name, COUNT(*) AS n FROM base_clients WHERE product != '' GROUP BY product ORDER BY n DESC, name LIMIT 100").all()
  ]);
  return H.json({
    clients: (rows.results || []).map(clientOut), found: found.n, page, pageSize: PAGE,
    total: totals.total, bought: totals.bought, optout: totals.optout, unknown: totals.unknown, products: products.results || []
  });
}

async function oneClient(env, user, idStr, method, req) {
  const id = parseInt(idStr, 10);
  const cur = await env.DB.prepare('SELECT * FROM base_clients WHERE id = ?').bind(id).first();
  if (!cur) H.fail(404, 'Клиент не найден');
  if (method === 'DELETE') {
    H.requireAdmin(user);
    await cancelQueued(env, { clientId: id });
    await env.DB.batch([
      env.DB.prepare('DELETE FROM base_clients WHERE id = ?').bind(id),
      H.auditStmt(env, user.email, 'base-delete', null, null, `client#${id}`)
    ]);
    return H.json({ ok: true });
  }
  const b = await H.readJson(req);
  if (typeof b.optOut !== 'boolean') H.fail(400, 'Нечего менять');
  if (!b.optOut) H.requireAdmin(user);                 // anyone may stop messages to a client, only the admin may allow them again
  await setOptOut(env, cur, b.optOut);
  await H.auditStmt(env, user.email, b.optOut ? 'base-optout' : 'base-optin', null, null, `client#${id}`).run();
  return H.json({ ok: true });
}
async function setOptOut(env, client, on) {
  const ts = iso(Date.now());
  await env.DB.prepare('UPDATE base_clients SET opt_out = ?, opt_out_at = ?, updated_at = ? WHERE id = ?').bind(on ? 1 : 0, on ? ts : '', ts, client.id).run();
  if (on) await cancelQueued(env, { clientId: client.id });
}

/* ---------- «СТОП» ---------- */
const STOP_START = ['стоп', 'stop', 'не пишите', 'больше не пишите', 'отпишите', 'удалите мой номер', 'тоқта', 'тоқтат', 'жазбаңыз', 'жазбаңыздар',
  'керек емес', 'токта', 'токтат', 'жазбаныз', 'жазбаныздар'];
const STOP_ALONE = ['не нужно'];          // only as the whole message: «не нужно пока, напишите позже» is not a refusal
const FILLER = 'пожалуйста|прошу|мне|маған|маган|өтінемін|отинемин|здравствуйте|спасибо|рахмет';
export function isStop(text, { strict = false } = {}) {
  let t = String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!t || t.length > 300) return false;
  t = t.replace(new RegExp(`^(?:(?:${FILLER}) )+`, 'u'), '');
  const bare = t.replace(new RegExp(`(?: (?:${FILLER}))+$`, 'u'), '');
  if (!strict && STOP_ALONE.includes(bare)) return true;
  return STOP_START.some((p) => bare === p || t.startsWith(p + ' '));
}

/* ---------- message text ---------- */
export const STOP_LINE = 'Если писать вам больше не нужно, ответьте СТОП.';
const MAX_VARIANTS = 3;
function niceName(n) {
  const s = String(n || '').trim().replace(/\s+/g, ' ');
  return /^\p{L}[\p{L}' -]{1,29}$/u.test(s) ? s : '';
}
// {имя} and {товар}; without a known name the greeting reads naturally; the STOP line is always appended.
export function renderText(template, name, product) {
  const nm = niceName(name);
  const goods = product && !isBlockedProduct(product) ? product : 'наш товар';
  let t = String(template || '').split(STOP_LINE).join('').trim();
  if (nm) t = t.split('{имя}').join(nm);
  else {
    t = t.replace(/[ \t]*,[ \t]*\{имя\}/g, '').replace(/\{имя\}[ \t]*,[ \t]*/g, '').replace(/[ \t]*\{имя\}/g, '')
      .replace(/^[ \t]*[,.!:;—-]+[ \t]*/, '').trim();
    t = t.charAt(0).toUpperCase() + t.slice(1);
  }
  t = t.split('{товар}').join(goods);
  return (t + '\n\n' + STOP_LINE).trim();
}

/* ---------- campaigns ---------- */
const safeJson = (s, d) => { try { return JSON.parse(s); } catch (e) { return d; } };
function campaignTexts(v) {
  if (!Array.isArray(v)) H.fail(400, 'Впишите текст сообщения');
  const list = v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
  if (!list.length) H.fail(400, 'Впишите текст сообщения');
  if (list.length > MAX_VARIANTS) H.fail(400, 'Не больше трёх вариантов текста');
  if (list.some((t) => t.length > 1000)) H.fail(400, 'Текст длиннее 1000 знаков');
  return list;
}
async function campaignProduct(env, id) {
  if (!id) return null;
  return env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
}
// The hard rules of a campaign: nothing blocked anywhere; a product needs its composition (or be a household thing);
// no promises of healing; no «гарантия / 100 %» for cosmetics and supplements.
function assertAllowed(name, product, texts) {
  const all = [name, ...texts].join(' \n ');
  const hit = blockedReason(all);
  if (hit) H.fail(400, hit, { code: 'blocked_goods' });
  if (product) {
    const gate = productGate(product);
    if (gate) H.fail(400, gate, { code: 'blocked_goods' });
  }
  if (medicalClaim(all) || (product && product.agent_kind !== 'thing' && warrantyClaim(all))) {
    H.fail(400, 'В тексте есть обещание лечения или гарантии («лечит», «от псориаза», «100 %»). Уберите его.', { code: 'claim' });
  }
}
async function saveCampaign(env, user, idStr, b) {
  H.requireAdmin(user);
  const id = idStr ? parseInt(idStr, 10) : 0;
  const cur = id ? await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first() : null;
  if (id && !cur) H.fail(404, 'Рассылка не найдена');
  const name = 'name' in b ? H.str(b.name, 100, 'Название') : cur ? cur.name : '';
  if (!name) H.fail(400, 'Впишите название рассылки');
  const texts = 'texts' in b ? campaignTexts(b.texts) : cur ? safeJson(cur.texts, []) : campaignTexts(undefined);
  const productId = 'productId' in b ? H.str(b.productId, 64, 'Товар') : cur ? cur.product_id || '' : '';
  const product = await campaignProduct(env, productId);
  if (productId && !product) H.fail(400, 'Товар не найден');
  const filter = 'filter' in b ? cleanFilter(b.filter) : cur ? safeJson(cur.filter, {}) : cleanFilter({});
  const active = 'active' in b ? (b.active ? 1 : 0) : cur ? cur.active : 1;
  if (active) assertAllowed(name, product, texts);          // switching a campaign off is always possible
  const ts = iso(Date.now());
  if (cur) {
    await env.DB.prepare('UPDATE campaigns SET name = ?, product_id = ?, texts = ?, filter = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(name, productId || null, JSON.stringify(texts), JSON.stringify(filter), active, ts, id).run();
    if (!active) await cancelQueued(env, { campaignId: id });
    return H.json({ ok: true, id });
  }
  const r = await env.DB.prepare('INSERT INTO campaigns (name, product_id, texts, filter, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(name, productId || null, JSON.stringify(texts), JSON.stringify(filter), active, ts, ts).run();
  await H.auditStmt(env, user.email, 'campaign-add', null, null, `campaign#${r.meta.last_row_id}`).run();
  return H.json({ ok: true, id: r.meta.last_row_id }, 201);
}
async function loadCampaign(env, idStr) {
  const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(parseInt(idStr, 10)).first();
  if (!c || !c.active) H.fail(404, 'Рассылка не найдена');
  const product = await campaignProduct(env, c.product_id);
  const texts = safeJson(c.texts, []);
  assertAllowed(c.name, product, texts);
  if (!texts.length) H.fail(400, 'Впишите текст сообщения');
  return Object.assign({}, c, { texts, product, filter: cleanFilter(safeJson(c.filter, {})) });
}

/* ---------- limits and safety stops ---------- */
export const DAY_LIMIT = 100;                 // first messages per business number per Almaty day
const BATCH_SIZES = [10, 25];
const HOUR_FROM = 9, HOUR_TO = 21;
const GAP_MS = 60 * 1000;                     // one batch message a minute
const SILENCE_DAYS = 14, RECENT_DAYS = 3;
const OPEN_ORDER = ['new', 'accepted', 'pay', 'reserve', 'paid', 'sent'];
export const inHours = (ms) => almatyHour(ms) >= HOUR_FROM && almatyHour(ms) < HOUR_TO;
const last10 = (v) => String(v == null ? '' : v).replace(/\D/g, '').slice(-10);

async function setting(env, key) {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return r ? r.value : '';
}
const putSetting = (env, key, value) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value);
const stopKey = (id) => 'send_stop_' + id, resumeKey = (id) => 'send_resume_' + id;

async function findReason(env, num) {
  const conn = await env.DB.prepare("SELECT state FROM connector WHERE phone = ? AND token_hash != ''").bind(num.phone).first();
  if (conn && conn.state === 'banned') return 'WhatsApp не пускает этот номер: возможно, он заблокирован.';
  if (conn && conn.state === 'logged_out') return 'Номер отвязан от сервера WhatsApp.';
  const since = await setting(env, resumeKey(num.id));
  const { results: last } = await env.DB.prepare(
    "SELECT status FROM base_sends WHERE number_id = ? AND status IN ('sent', 'failed') AND done_at > ? ORDER BY done_at DESC, id DESC LIMIT 3"
  ).bind(num.id, since).all();
  if (last.length === 3 && last.every((r) => r.status === 'failed')) return 'Три сообщения подряд не отправились.';
  const bad = await env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(stopped_at != '') AS s FROM base_sends WHERE number_id = ? AND status = 'sent' AND created_at > ? " +
    "GROUP BY campaign_id HAVING COUNT(*) >= 25 AND SUM(stopped_at != '') * 100 > COUNT(*) * 8 LIMIT 1"
  ).bind(num.id, since).first();
  if (bad) return `Слишком многие отвечают СТОП: ${bad.s} из ${bad.n} (больше 8 %). Проверьте текст и кому пишем.`;
  return '';
}
// The active stop of a number ({reason, at}) or null. A newly found reason is stored and cancels what is still queued.
export async function safetyCheck(env, num) {
  if (!num) return null;
  const had = safeJson(await setting(env, stopKey(num.id)), null);
  if (had) return had;
  const reason = await findReason(env, num);
  if (!reason) return null;
  const stop = { reason, at: iso(Date.now()) };
  await putSetting(env, stopKey(num.id), JSON.stringify(stop)).run();
  await cancelQueued(env, { numberId: num.id });
  return stop;
}
const numberById = (env, id) => env.DB.prepare('SELECT * FROM wa_numbers WHERE id = ?').bind(id).first();
// The connector reports banned / logged_out.
export async function onConnectorDown(env, phone) {
  const num = phone ? await env.DB.prepare('SELECT * FROM wa_numbers WHERE phone = ?').bind(phone).first() : null;
  if (!num) return;
  const any = await env.DB.prepare('SELECT 1 AS x FROM base_sends WHERE number_id = ? LIMIT 1').bind(num.id).first();
  if (any) await safetyCheck(env, num);
}

async function numberReady(env, num) {
  if (!num || num.status !== 'active') return false;
  const conn = await H.boundConnector(env, num);
  const seen = conn ? Date.parse(conn.last_seen_at || '') : 0;
  return !!(conn && conn.state === 'open' && seen && Date.now() - seen <= H.CONNECTOR_STALE_MS);
}
async function pickNumber(env, id) {
  if (id) {
    const n = await numberById(env, id);
    if (!n) H.fail(400, 'Номер не найден');
    return n;
  }
  const { results } = await env.DB.prepare("SELECT * FROM wa_numbers WHERE connection = 'qr' AND status = 'active' ORDER BY is_current DESC, id").all();
  for (const n of results || []) if (await numberReady(env, n)) return n;
  if (results && results[0]) return results[0];
  H.fail(409, 'Нет подключённого номера WhatsApp. Подключите его в Настройках.');
  return null;
}
const sentToday = async (env, numberId) => (await env.DB.prepare(
  "SELECT COUNT(*) AS n FROM base_sends WHERE number_id = ? AND created_at >= ? AND status != 'cancelled'"
).bind(numberId, almatyDayStart(Date.now())).first()).n;

// Why this number cannot send right now ('' = it can).
async function sendBlock(env, num) {
  const stop = await safetyCheck(env, num);
  if (stop) return 'Отправка с этого номера остановлена. ' + stop.reason;
  if (!(await numberReady(env, num))) return 'Сервер WhatsApp этого номера не на связи. Включите ноутбук и подождите минуту.';
  if (!inHours(Date.now())) return 'Рассылка работает только с 09:00 до 21:00 по Алматы.';
  if ((await sentToday(env, num.id)) >= DAY_LIMIT) return `Сегодня с этого номера уже ${DAY_LIMIT} сообщений. Продолжим завтра.`;
  return '';
}

/* ---------- who gets the next batch ---------- */
async function eligible(env, campaign, num, size, onlyIds) {
  const now = Date.now();
  const where = [
    'b.opt_out = 0',
    // a phone-book contact is written to only once it is known to be a client
    "(b.is_client = 1 OR (b.is_client = 0 AND EXISTS (SELECT 1 FROM contacts k WHERE k.channel = 'whatsapp' AND k.ext_id = b.phone AND k.by_base = 0)))",
    'b.phone NOT IN (SELECT phone FROM wa_numbers)',
    "(b.number_id IS NULL OR b.number_id = ? OR b.number_id IN (SELECT id FROM wa_numbers WHERE status != 'active' OR connection != 'qr'))",
    "NOT EXISTS (SELECT 1 FROM base_sends s WHERE s.campaign_id = ? AND s.client_id = b.id AND s.status != 'cancelled')",
    'b.last_sent_at <= ?',
    "NOT EXISTS (SELECT 1 FROM contacts c WHERE c.channel = 'whatsapp' AND c.ext_id = b.phone AND c.last_message_at > ?)"
  ];
  const binds = [num.id, campaign.id, iso(now - SILENCE_DAYS * 86400000), iso(now - RECENT_DAYS * 86400000)];
  filterSql(env, campaign.filter, where, binds);
  if (onlyIds) { where.push(`b.id IN (${onlyIds.map(() => '?').join(',')})`); binds.push(...onlyIds); }
  const { results: open } = await env.DB.prepare(`SELECT phone FROM orders WHERE status IN (${OPEN_ORDER.map(() => '?').join(',')})`).bind(...OPEN_ORDER).all();
  const busy = new Set((open || []).map((o) => last10(o.phone)).filter(Boolean));
  const out = [];
  for (let page = 0; out.length < size && page < 5; page++) {
    const { results } = await env.DB.prepare(
      `SELECT b.* FROM base_clients b WHERE ${where.join(' AND ')} ORDER BY b.sends, b.bought DESC, b.id LIMIT 300 OFFSET ${page * 300}`
    ).bind(...binds).all();
    let part = (results || []).filter((r) => !busy.has(last10(r.phone)));
    part = await dropRefused(env, part.slice(0, size - out.length + 10));
    out.push(...part.slice(0, size - out.length));
    if ((results || []).length < 300) break;
  }
  return out;
}
// A client whose chat already holds a clear «не пишите» (from before the base existed) is marked and left out.
async function dropRefused(env, clients) {
  if (!clients.length) return clients;
  const part = clients.slice(0, 90);
  const { results } = await env.DB.prepare(
    "SELECT c.ext_id, m.body FROM messages m JOIN contacts c ON c.id = m.contact_id WHERE c.channel = 'whatsapp' " +
    `AND c.ext_id IN (${part.map(() => '?').join(',')}) AND m.direction = 'in' AND m.type = 'text' AND length(m.body) <= 80`
  ).bind(...part.map((c) => c.phone)).all();
  const refused = new Set((results || []).filter((r) => isStop(r.body, { strict: true })).map((r) => r.ext_id));
  if (!refused.size) return clients;
  const ts = iso(Date.now());
  await env.DB.batch(part.filter((c) => refused.has(c.phone)).map((c) =>
    env.DB.prepare('UPDATE base_clients SET opt_out = 1, opt_out_at = ?, updated_at = ? WHERE id = ?').bind(ts, ts, c.id)));
  return clients.filter((c) => !refused.has(c.phone));
}
function batchSize(v) {
  const n = Number(v) || 25;
  if (!BATCH_SIZES.includes(n)) H.fail(400, 'Пачка: 10 или 25');
  return n;
}
function textFor(campaign, client, variant) {
  // a phone-book name is often a private note («Айгуль соседка»): never put it into a greeting
  return renderText(campaign.texts[variant], client.source === 'phonebook' ? '' : client.name, campaign.product ? campaign.product.name : client.product);
}

// Shows the next batch with the final texts. Nothing is sent.
async function previewBatch(env, idStr, b) {
  const campaign = await loadCampaign(env, idStr);
  const num = await pickNumber(env, Number(b.numberId) || 0);
  await syncSends(env);
  const size = batchSize(b.size);
  const today = await sentToday(env, num.id);
  const list = await eligible(env, campaign, num, Math.min(size, Math.max(0, DAY_LIMIT - today)), null);
  const done = (await env.DB.prepare("SELECT COUNT(*) AS n FROM base_sends WHERE campaign_id = ? AND status != 'cancelled'").bind(campaign.id).first()).n;
  const items = list.map((c, i) => {
    const variant = (done + i) % campaign.texts.length;
    return { clientId: c.id, name: c.name, phone: c.phone, product: c.product, variant, text: textFor(campaign, c, variant) };
  }).filter((x) => !isBlockedProduct(x.text));
  return H.json({ numberId: num.id, numberLabel: num.label || num.phone, today, limit: DAY_LIMIT, blocked: await sendBlock(env, num), items });
}

// «Отправить»: every client is checked again, the text is made again on the server, then everything is queued in one batch.
async function sendBatch(env, user, idStr, b) {
  const campaign = await loadCampaign(env, idStr);
  const num = await pickNumber(env, Number(b.numberId) || 0);
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) H.fail(400, 'Некому отправлять');
  if (items.length > 25) H.fail(400, 'Не больше 25 за раз');
  const variants = new Map();
  for (const x of items) {
    const id = Number(x && x.clientId), v = Number(x && x.variant) || 0;
    if (!Number.isInteger(id) || id < 1 || !Number.isInteger(v) || v < 0 || v >= campaign.texts.length) H.fail(400, 'Список изменился: откройте его заново');
    variants.set(id, v);
  }
  // one batch at a time, so two presses cannot pass the limits together
  const lock = await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('send_lock', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value < ?2"
  ).bind(iso(Date.now()), iso(Date.now() - 30000)).run();
  if (!lock.meta.changes) H.fail(409, 'Пачка уже отправляется. Подождите немного.');
  try {
    await syncSends(env);
    const block = await sendBlock(env, num);
    if (block) H.fail(409, block);
    const room = DAY_LIMIT - (await sentToday(env, num.id));
    const ok = await eligible(env, campaign, num, Math.min(room, variants.size), [...variants.keys()]);
    if (!ok.length) H.fail(409, 'Этим клиентам сейчас писать нельзя. Откройте список заново.');
    const queued = await queueBatch(env, user, campaign, num, ok.map((c) => ({ client: c, text: textFor(campaign, c, variants.get(c.id)) })));
    return H.json({ ok: true, queued, skipped: variants.size - queued });
  } finally {
    await env.DB.prepare("DELETE FROM settings WHERE key = 'send_lock'").run();
  }
}

// The same rows queueOutgoing writes (chat, message 'queued', outbox), for up to 25 clients in one DB.batch.
async function queueBatch(env, user, campaign, num, items) {
  const now = Date.now(), ts = iso(now);
  const tail = await env.DB.prepare("SELECT MAX(not_before) AS t FROM outbox WHERE number_id = ? AND status = 'queued' AND not_before != ''").bind(num.id).first();
  const start = Math.max(now, tail && tail.t ? Date.parse(tail.t) + GAP_MS : 0);
  const stmts = [];
  let n = 0;
  for (const { client: c, text } of items) {
    const at = start + n * GAP_MS;
    if (!inHours(at) || isBlockedProduct(text)) continue;
    n++;
    const preview = ('Вы: ' + text.replace(/\s+/g, ' ')).slice(0, 120);
    const mine = "channel = 'whatsapp' AND ext_id = ?";
    stmts.push(
      env.DB.prepare("DELETE FROM base_sends WHERE campaign_id = ? AND client_id = ? AND status = 'cancelled'").bind(campaign.id, c.id),
      // a chat we open ourselves: «Старый клиент», marked by_base so that it is not counted as a new inquiry
      env.DB.prepare(
        'INSERT INTO contacts (channel, ext_id, phone, id_kind, name, traffic, number_id, first_message_at, by_base, created_at, updated_at) ' +
        "SELECT 'whatsapp', ?1, ?1, 'pn', ?2, 'old', ?3, ?4, 1, ?4, ?4 WHERE NOT EXISTS (SELECT 1 FROM contacts WHERE channel = 'whatsapp' AND ext_id = ?1)"
      ).bind(c.phone, c.name, num.id, ts),
      env.DB.prepare(`UPDATE contacts SET number_id = ?, updated_at = ? WHERE ${mine}`).bind(num.id, ts, c.phone),
      env.DB.prepare(
        'INSERT INTO messages (contact_id, direction, number_id, ext_msg_id, type, body, status, from_app, ts, created_at, by_bot) ' +
        `SELECT id, 'out', ?, NULL, 'text', ?, 'queued', 0, ?, ?, 2 FROM contacts WHERE ${mine}`
      ).bind(num.id, text, ts, ts, c.phone),
      env.DB.prepare(
        'INSERT INTO outbox (contact_id, message_id, number_id, to_ext, type, text, media_ref, status, created_at, updated_at, not_before) ' +
        `SELECT id, last_insert_rowid(), ?, ext_id, 'text', ?, '', 'queued', ?, ?, ? FROM contacts WHERE ${mine}`
      ).bind(num.id, text, ts, ts, iso(at), c.phone),
      env.DB.prepare(
        'INSERT INTO base_sends (campaign_id, client_id, number_id, text, status, outbox_id, message_id, created_at) ' +
        "SELECT ?, ?, ?, ?, 'queued', id, message_id, ? FROM outbox WHERE id = last_insert_rowid()"
      ).bind(campaign.id, c.id, num.id, text, ts),
      env.DB.prepare(`UPDATE contacts SET last_message_at = ?, last_preview = ? WHERE ${mine}`).bind(ts, preview, c.phone),
      env.DB.prepare(
        "UPDATE base_clients SET status = 'queued', last_sent_at = ?, sends = sends + 1, updated_at = ?, " +
        `contact_id = (SELECT id FROM contacts WHERE ${mine}) WHERE id = ?`
      ).bind(ts, ts, c.phone, c.id)
    );
  }
  if (!n) H.fail(409, 'Сегодня уже поздно отправлять: рассылка до 21:00.');
  stmts.push(H.auditStmt(env, user.email, 'base-send', null, null, `campaign#${campaign.id} ${n}`));
  await env.DB.batch(stmts);
  return n;
}

// Takes back batch messages that have not left yet. A message never handed to the phone disappears from the chat.
export async function cancelQueued(env, { clientId, numberId, campaignId } = {}) {
  const mark = iso(Date.now()) + '#' + crypto.getRandomValues(new Uint32Array(1))[0];
  const cond = [], binds = [];
  if (clientId) { cond.push('client_id = ?'); binds.push(clientId); }
  if (numberId) { cond.push('number_id = ?'); binds.push(numberId); }
  if (campaignId) { cond.push('campaign_id = ?'); binds.push(campaignId); }
  if (!cond.length) cond.push('1 = 1');
  const r = await env.DB.prepare(
    "UPDATE base_sends SET status = 'cancelled', done_at = ? WHERE status = 'queued' AND outbox_id IN (SELECT id FROM outbox WHERE status = 'queued') AND " + cond.join(' AND ')
  ).bind(mark, ...binds).run();
  if (!r.meta.changes) return 0;
  const mine = 'SELECT outbox_id FROM base_sends WHERE done_at = ?1';
  const msgs = `SELECT message_id FROM outbox WHERE message_id IS NOT NULL AND id IN (${mine})`;
  const chats = `SELECT contact_id FROM outbox WHERE id IN (${mine})`;
  await env.DB.batch([
    env.DB.prepare(`UPDATE messages SET status = 'failed' WHERE status = 'queued' AND id IN (${msgs} AND attempts > 0)`).bind(mark),
    env.DB.prepare(`DELETE FROM messages WHERE status = 'queued' AND id IN (${msgs} AND attempts = 0)`).bind(mark),
    env.DB.prepare(`UPDATE outbox SET status = 'failed', error = 'Отменено', updated_at = ?2 WHERE id IN (${mine})`).bind(mark, iso(Date.now())),
    env.DB.prepare(
      "UPDATE contacts SET last_message_at = COALESCE((SELECT m.ts FROM messages m WHERE m.contact_id = contacts.id ORDER BY m.ts DESC, m.id DESC LIMIT 1), ''), " +
      "last_preview = COALESCE((SELECT substr(CASE m.direction WHEN 'out' THEN 'Вы: ' ELSE '' END || CASE WHEN m.body != '' THEN m.body ELSE '[Вложение]' END, 1, 120) " +
      `FROM messages m WHERE m.contact_id = contacts.id ORDER BY m.ts DESC, m.id DESC LIMIT 1), '') WHERE id IN (${chats})`
    ).bind(mark),
    env.DB.prepare(
      'UPDATE base_clients SET sends = MAX(0, sends - 1), ' +
      "last_sent_at = COALESCE((SELECT MAX(s.created_at) FROM base_sends s WHERE s.client_id = base_clients.id AND s.status != 'cancelled'), ''), " +
      "status = CASE WHEN status != 'queued' THEN status WHEN last_reply_at != '' THEN 'replied' WHEN sends > 1 THEN 'sent' ELSE 'new' END " +
      'WHERE id IN (SELECT client_id FROM base_sends WHERE done_at = ?1)'
    ).bind(mark),
    env.DB.prepare(`DELETE FROM contacts WHERE by_base = 1 AND id IN (${chats}) AND NOT EXISTS (SELECT 1 FROM messages WHERE contact_id = contacts.id)`).bind(mark)
  ]);
  return r.meta.changes;
}

/* ---------- what happened to the messages ---------- */
// Called with an outbox item that just became 'sent' or 'failed'.
export async function onOutboxDone(env, outboxId, ok) {
  const ts = iso(Date.now());
  const { results } = await env.DB.prepare(
    "UPDATE base_sends SET status = ?, done_at = ?, sent_at = ? WHERE outbox_id = ? AND status = 'queued' RETURNING client_id, number_id"
  ).bind(ok ? 'sent' : 'failed', ts, ok ? ts : '', outboxId).all();
  for (const s of results || []) {
    await env.DB.prepare("UPDATE base_clients SET status = ?, updated_at = ? WHERE id = ? AND status = 'queued'").bind(ok ? 'sent' : 'failed', ts, s.client_id).run();
    if (!ok) await safetyCheck(env, await numberById(env, s.number_id));
  }
}
// Catches outbox rows that changed without an acknowledgement (expired, the number was switched).
export async function syncSends(env) {
  const { results } = await env.DB.prepare(
    "SELECT s.outbox_id AS id, o.status FROM base_sends s JOIN outbox o ON o.id = s.outbox_id WHERE s.status = 'queued' AND o.status IN ('sent', 'failed') LIMIT 30"
  ).all();
  for (const r of results || []) await onOutboxDone(env, r.id, r.status === 'sent');
}

// The one batch message that is due now (at most one a minute per number, only in the day hours). Ordinary chat replies
// do not come through here, so they are never held back. Returns the claimed outbox rows.
export async function claimBatchItem(env, numberId, claimTs, columns, ncBefore) {
  const now = Date.now();
  if (!inHours(now)) return [];
  const due = await env.DB.prepare(
    "SELECT id FROM outbox WHERE status = 'queued' AND number_id = ? AND not_before != '' AND not_before <= ? AND (error NOT LIKE '%not connected%' OR updated_at < ?) ORDER BY id LIMIT 1"
  ).bind(numberId, iso(now), ncBefore).first();
  if (!due) return [];
  const gate = await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE settings.value <= ?3'
  ).bind('batch_claim_' + numberId, iso(now), iso(now - GAP_MS)).run();
  if (!gate.meta.changes) return [];
  const { results } = await env.DB.prepare(
    `UPDATE outbox SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'queued' RETURNING ${columns}`
  ).bind(claimTs, due.id).all();
  return results || [];
}

/* ---------- the client answers ---------- */
// Live inbound message of any chat (never history).
export async function onInbound(env, contact, msg, ts) {
  let phone = contact.id_kind === 'lid' ? '' : contact.ext_id;
  if (!phone) {
    const a = await env.DB.prepare('SELECT phone FROM wa_alias WHERE lid = ?').bind(contact.ext_id).first();
    phone = a ? a.phone : '';
  }
  const client = phone ? await env.DB.prepare('SELECT * FROM base_clients WHERE phone = ?').bind(phone).first() : null;
  if (!client) return { optOut: false };
  const stop = msg.type === 'text' && isStop(msg.body);
  const at = ts || iso(Date.now());
  if (client.sends > 0 || stop) await cancelQueued(env, { clientId: client.id });   // they wrote first: the batch message waits no more
  const send = await env.DB.prepare(
    "SELECT id, number_id, replied_at FROM base_sends WHERE client_id = ? AND status NOT IN ('cancelled', 'failed') AND created_at > ? ORDER BY id DESC LIMIT 1"
  ).bind(client.id, iso(Date.now() - 30 * 86400000)).first();
  if (stop) {
    await setOptOut(env, client, true);
    if (send) {
      await env.DB.prepare("UPDATE base_sends SET stopped_at = ?, replied_at = CASE WHEN replied_at = '' THEN ? ELSE replied_at END WHERE id = ?").bind(at, at, send.id).run();
      await safetyCheck(env, await numberById(env, send.number_id));
    }
    return { optOut: true };
  }
  const stmts = [env.DB.prepare(
    "UPDATE base_clients SET last_reply_at = ?1, status = CASE WHEN status IN ('queued', 'sent', 'replied') AND ?2 = 1 THEN 'replied' ELSE status END WHERE id = ?3"
  ).bind(at, send ? 1 : 0, client.id)];
  if (send && !send.replied_at) stmts.push(env.DB.prepare('UPDATE base_sends SET replied_at = ? WHERE id = ?').bind(at, send.id));
  await env.DB.batch(stmts);
  return { optOut: !!client.opt_out };
}
// A new order: the client of that phone is a client for certain.
export async function onOrder(env, phone) {
  const p = normPhone(phone);
  if (p) {
    await env.DB.prepare(
      "UPDATE base_clients SET status = CASE WHEN status IN ('queued', 'sent', 'replied') THEN 'ordered' ELSE status END, is_client = CASE WHEN is_client = 0 THEN 1 ELSE is_client END WHERE phone = ?"
    ).bind(p).run();
  }
}

/* ---------- campaigns and their results ---------- */
async function campaignStats(env) {
  const { results: agg } = await env.DB.prepare(
    "SELECT s.campaign_id AS id, SUM(s.status = 'sent') AS sent, SUM(s.status = 'queued') AS queued, SUM(s.status = 'failed') AS failed, " +
    "SUM(s.replied_at != '') AS replied, SUM(s.stopped_at != '') AS stopped, SUM(COALESCE(m.status IN ('delivered', 'read'), 0)) AS delivered, " +
    "SUM(COALESCE(m.status = 'read', 0)) AS seen FROM base_sends s LEFT JOIN outbox o ON o.id = s.outbox_id AND s.status = 'sent' " +
    "LEFT JOIN messages m ON o.ext_msg_id != '' AND m.ext_msg_id = o.ext_msg_id GROUP BY s.campaign_id"
  ).all();
  const stats = new Map((agg || []).map((r) => [r.id, Object.assign({ orders: 0, sum: 0 }, r)]));
  // orders of the same phone within 30 days after a message, not cancelled; each order counts once, for the latest message
  const { results: sent } = await env.DB.prepare(
    "SELECT s.campaign_id AS cid, s.sent_at, b.phone FROM base_sends s JOIN base_clients b ON b.id = s.client_id WHERE s.status = 'sent' ORDER BY s.sent_at"
  ).all();
  if (!sent || !sent.length) return stats;
  const byPhone = new Map();
  for (const s of sent) { const k = last10(s.phone); if (!byPhone.has(k)) byPhone.set(k, []); byPhone.get(k).push(s); }
  const { results: orders } = await env.DB.prepare(
    "SELECT o.phone, o.created_at, o.sum + COALESCE((SELECT SUM(i.sum) FROM order_items i WHERE i.order_id = o.id), 0) AS total FROM orders o WHERE o.status != 'cancel' AND o.created_at >= ?"
  ).bind(sent[0].sent_at).all();
  for (const o of orders || []) {
    const at = Date.parse(o.created_at);
    const hit = (byPhone.get(last10(o.phone)) || []).filter((s) => { const d = at - Date.parse(s.sent_at); return d >= 0 && d <= 30 * 86400000; }).pop();
    if (hit && stats.has(hit.cid)) { stats.get(hit.cid).orders++; stats.get(hit.cid).sum += o.total; }
  }
  return stats;
}
async function sendingState(env) {
  await syncSends(env);
  const { results: nums } = await env.DB.prepare("SELECT * FROM wa_numbers WHERE connection = 'qr' OR id IN (SELECT DISTINCT number_id FROM base_sends) ORDER BY is_current DESC, id").all();
  const numbers = [];
  for (const n of nums || []) {
    const stop = await safetyCheck(env, n);
    const q = await env.DB.prepare("SELECT COUNT(*) AS n, MAX(not_before) AS t FROM outbox WHERE number_id = ? AND status = 'queued' AND not_before != ''").bind(n.id).first();
    numbers.push({ id: n.id, label: n.label, phone: n.phone, online: await numberReady(env, n), today: await sentToday(env, n.id), limit: DAY_LIMIT, queued: q.n, lastAt: q.t || '', stop });
  }
  const { results: camps } = await env.DB.prepare('SELECT * FROM campaigns ORDER BY active DESC, id DESC LIMIT 100').all();
  const stats = await campaignStats(env);
  const campaigns = (camps || []).map((c) => {
    const s = stats.get(c.id) || {};
    const report = {};
    ['sent', 'queued', 'failed', 'replied', 'stopped', 'delivered', 'seen', 'orders', 'sum'].forEach((k) => { report[k] = Number(s[k]) || 0; });
    return { id: c.id, name: c.name, productId: c.product_id || '', texts: safeJson(c.texts, []), filter: cleanFilter(safeJson(c.filter, {})), active: !!c.active, report };
  });
  return H.json({ numbers, campaigns, inHours: inHours(Date.now()), stopLine: STOP_LINE });
}

/* ---------- routes ---------- */
// Session routes under /api/base; null when the path is not ours.
export async function api(req, env, url, user) {
  const p = url.pathname, m = req.method;
  let mt;
  if (p !== '/api/base' && !p.startsWith('/api/base/')) return null;
  if (p === '/api/base' && m === 'GET') return listClients(env, url);
  if (p === '/api/base/import' && m === 'POST') { H.requireAdmin(user); return importRows(env, user, await H.readJson(req)); }
  if (p === '/api/base/from-crm' && m === 'POST') { H.requireAdmin(user); return fromCrm(env, user, await H.readJson(req)); }
  if (p === '/api/base/mark' && m === 'POST') { H.requireAdmin(user); return markClients(env, user, await H.readJson(req)); }
  if (p === '/api/base/sending' && m === 'GET') return sendingState(env);
  if (p === '/api/base/campaigns' && m === 'POST') return saveCampaign(env, user, '', await H.readJson(req));
  if ((mt = p.match(/^\/api\/base\/campaigns\/(\d+)$/)) && m === 'PATCH') return saveCampaign(env, user, mt[1], await H.readJson(req));
  if ((mt = p.match(/^\/api\/base\/campaigns\/(\d+)\/preview$/)) && m === 'POST') return previewBatch(env, mt[1], await H.readJson(req));
  if ((mt = p.match(/^\/api\/base\/campaigns\/(\d+)\/send$/)) && m === 'POST') return sendBatch(env, user, mt[1], await H.readJson(req));
  if (p === '/api/base/stop' && m === 'POST') {
    const n = await cancelQueued(env, {});
    await H.auditStmt(env, user.email, 'base-stop', null, null, String(n)).run();
    return H.json({ ok: true, cancelled: n });
  }
  if (p === '/api/base/resume' && m === 'POST') {
    H.requireAdmin(user);
    const b = await H.readJson(req);
    const num = await numberById(env, Number(b.numberId) || 0);
    if (!num) H.fail(400, 'Номер не найден');
    const conn = await env.DB.prepare("SELECT state FROM connector WHERE phone = ? AND token_hash != ''").bind(num.phone).first();
    if (conn && (conn.state === 'banned' || conn.state === 'logged_out')) H.fail(409, 'Номер всё ещё не подключён к WhatsApp.');
    await env.DB.batch([
      putSetting(env, resumeKey(num.id), iso(Date.now())),
      env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(stopKey(num.id)),
      H.auditStmt(env, user.email, 'base-resume', null, null, `number#${num.id}`)
    ]);
    return H.json({ ok: true });
  }
  if ((mt = p.match(/^\/api\/base\/(\d+)$/)) && (m === 'PATCH' || m === 'DELETE')) return oneClient(env, user, mt[1], m, req);
  H.fail(404, 'Не найдено');
  return null;
}
