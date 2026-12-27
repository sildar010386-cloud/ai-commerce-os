// «Жильцы»: flats, residents, rent, deposits. Every change writes one line to homes_log in the same batch, so the journal cannot miss anything.
// Allowed for the owner (admin) and for logins with homes_only = 1. The month arithmetic (who owes what) lives in public/homes.js.
import { normPhone } from './clients.js';

let H = null;
export function setup(helpers) { H = helpers; }

const METHODS = ['На счёт ИП', 'Kaspi', 'Наличные', 'Другое'];
const ALMATY_MS = 5 * 3600000;
const now = () => new Date().toISOString();
const today = () => new Date(Date.now() + ALMATY_MS).toISOString().slice(0, 10);
const isMonth = (v) => typeof v === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(v);
const isDay = (v) => typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const nextMonth = (m) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
const money = (v, label) => H.numIn(v, 0, 5000000, label, true);
const ru = (d) => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
const ruMonth = (m) => m.slice(5) + '.' + m.slice(0, 4);
const tg = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸';
const month = (v, label) => { if (!isMonth(v)) H.fail(400, `Поле «${label}»: выберите месяц`); return v; };
const day = (v, label, empty) => { if (empty && (v == null || v === '')) return ''; if (!isDay(v)) H.fail(400, `Поле «${label}»: укажите дату`); return v; };
function phone(v, label) {
  const s = H.str(v, 40, label);
  if (!s) return '';
  const d = normPhone(s);
  if (!d) H.fail(400, `Поле «${label}»: проверьте номер`);
  return d;
}

const log = (env, user, personId, detail) => env.DB.prepare('INSERT INTO homes_log (at, actor, person_id, detail) VALUES (?, ?, ?, ?)').bind(now(), user.name || user.email, personId, detail);
const bump = (env) => env.DB.prepare("UPDATE revs SET n = n + 1 WHERE name = 'homes'");
const done = async (env, list) => { await env.DB.batch(list.concat(bump(env))); return H.json({ ok: true }); };

async function flatOf(env, id) {
  const f = await env.DB.prepare('SELECT f.*, (SELECT COUNT(*) FROM homes_people p WHERE p.flat_id = f.id AND p.left_on = \'\') AS busy FROM homes_flats f WHERE f.id = ?').bind(Number(id) || 0).first();
  if (!f) H.fail(404, 'Квартира не найдена');
  return f;
}
async function personOf(env, id) {
  const p = await env.DB.prepare('SELECT p.*, f.name AS flat FROM homes_people p JOIN homes_flats f ON f.id = p.flat_id WHERE p.id = ?').bind(Number(id) || 0).first();
  if (!p) H.fail(404, 'Жилец не найден');
  return p;
}
function needRoom(f) {
  if (f.busy >= f.beds) H.fail(409, `Квартира «${f.name}»: мест ${f.beds}, все заняты. Сначала измените число мест или отметьте выезд.`);
}

async function read(env, url) {
  const r = await env.DB.prepare("SELECT n FROM revs WHERE name = 'homes'").first();
  const rev = String(r ? r.n : 0);
  if (url.searchParams.get('rev') === rev) return H.json({ rev, same: true });
  const [flats, people, rents, payments, journal] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM homes_flats'),
    env.DB.prepare('SELECT * FROM homes_people ORDER BY id'),
    env.DB.prepare('SELECT * FROM homes_rents ORDER BY month'),
    env.DB.prepare('SELECT * FROM homes_payments ORDER BY id'),
    env.DB.prepare('SELECT * FROM homes_log ORDER BY id DESC LIMIT 300')
  ]);
  return H.json({
    rev, today: today(), methods: METHODS,
    flats: flats.results.map((f) => ({ id: f.id, name: f.name, beds: f.beds, note: f.note, example: !!f.example })),
    people: people.results.map((p) => ({
      id: p.id, flatId: p.flat_id, name: p.name, phone: p.phone, parent: p.parent, parentPhone: p.parent_phone, deposit: p.deposit, depositBack: p.deposit_back,
      contract: !!p.contract, until: p.until, movedIn: p.moved_in, leftOn: p.left_on, leftNote: p.left_note, note: p.note,
      rents: rents.results.filter((x) => x.person_id === p.id).map((x) => ({ month: x.month, amount: x.amount }))
    })),
    payments: payments.results.map((x) => ({ id: x.id, personId: x.person_id, month: x.month, amount: x.amount, method: x.method, paidOn: x.paid_on, actor: x.actor, at: x.at, voidAt: x.void_at, voidBy: x.void_by, voidNote: x.void_note })),
    log: journal.results.map((x) => ({ at: x.at, actor: x.actor, personId: x.person_id, detail: x.detail }))
  });
}

/* ---------- flats ---------- */
async function addFlats(env, user, b) {
  const list = Array.isArray(b.flats) ? b.flats : [b];
  if (!list.length || list.length > 60) H.fail(400, 'Можно добавить от 1 до 60 квартир за раз');
  const have = new Set((await env.DB.prepare('SELECT name FROM homes_flats').all()).results.map((x) => x.name.toLowerCase()));
  const rows = list.map((f) => {
    const name = H.str(f.name, 40, 'Квартира');
    if (!name) H.fail(400, 'Впишите номер или название квартиры');
    if (have.has(name.toLowerCase())) H.fail(409, `Квартира «${name}» уже есть`);
    have.add(name.toLowerCase());
    return { name, beds: H.numIn(f.beds, 1, 30, 'Мест', true), note: H.str(f.note, 300, 'Заметка') };
  });
  return done(env, [env.DB.prepare("INSERT INTO homes_flats (name, beds, note, created_at) SELECT json_extract(j.value, '$.name'), json_extract(j.value, '$.beds'), json_extract(j.value, '$.note'), ?2 FROM json_each(?1) j").bind(JSON.stringify(rows), now()),
    log(env, user, null, 'Добавлены квартиры: ' + rows.map((f) => `${f.name} (мест ${f.beds})`).join(', '))]);
}
async function editFlat(env, user, id, b) {
  const f = await flatOf(env, id);
  const name = 'name' in b ? H.str(b.name, 40, 'Квартира') : f.name, beds = 'beds' in b ? H.numIn(b.beds, 1, 30, 'Мест', true) : f.beds, note = 'note' in b ? H.str(b.note, 300, 'Заметка') : f.note;
  if (!name) H.fail(400, 'Впишите номер или название квартиры');
  if (beds < f.busy) H.fail(409, `В квартире «${f.name}» живут ${f.busy}, мест не может быть меньше`);
  const twin = (await env.DB.prepare('SELECT id, name FROM homes_flats WHERE id != ?').bind(f.id).all()).results.some((x) => x.name.toLowerCase() === name.toLowerCase());
  if (twin) H.fail(409, `Квартира «${name}» уже есть`);
  const ch = [];
  if (name !== f.name) ch.push(`название ${f.name} → ${name}`);
  if (beds !== f.beds) ch.push(`мест ${f.beds} → ${beds}`);
  if (note !== f.note) ch.push('заметка');
  if (!ch.length) return H.json({ ok: true });
  return done(env, [env.DB.prepare('UPDATE homes_flats SET name = ?, beds = ?, note = ? WHERE id = ?').bind(name, beds, note, f.id), log(env, user, null, `Квартира ${f.name}: ${ch.join(', ')}`)]);
}
async function dropFlat(env, user, id) {
  H.requireAdmin(user);
  const f = await flatOf(env, id);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM homes_people WHERE flat_id = ?').bind(f.id).first();
  if (n.n) H.fail(409, 'В этой квартире есть жильцы или их история, удалить нельзя');
  return done(env, [env.DB.prepare('DELETE FROM homes_flats WHERE id = ?').bind(f.id), log(env, user, null, `Квартира ${f.name} удалена`)]);
}

/* ---------- residents ---------- */
// Validates a new resident; `first` = the first month to pay, `firstSum` = another sum for that month only (moved in mid-month).
function newPerson(b) {
  const name = H.str(b.name, 120, 'Имя');
  if (!name) H.fail(400, 'Впишите имя жильца');
  const movedIn = day(b.movedIn || today(), 'Дата заселения');
  const rent = money(b.rent, 'Плата в месяц');
  const first = month(b.firstMonth || movedIn.slice(0, 7), 'Платит с месяца');
  const rents = [[first, b.firstSum === '' || b.firstSum == null ? rent : money(b.firstSum, 'За первый месяц')]];
  if (rents[0][1] !== rent) rents.push([nextMonth(first), rent]);
  return {
    name, movedIn, rent, rents, phone: phone(b.phone, 'Телефон'), parent: H.str(b.parent, 120, 'Родитель'), parentPhone: phone(b.parentPhone, 'Телефон родителя'),
    deposit: money(b.deposit || 0, 'Депозит'), contract: b.contract ? 1 : 0, until: day(b.until, 'Договор до', true), note: H.str(b.note, 500, 'Заметка')
  };
}
// Everything in one batch of a few statements (the free plan allows 50 queries per request, a list may have 200 people).
// list = [{flat: exact flat name, p, paid}]; rows are found again by their unique created_at stamp.
function insertPeople(env, user, list, flats, isExample) {
  const actor = user.name || user.email, at = now(), on = today();
  const people = [], rents = [], pays = [], logs = [];
  for (const { flat, p, paid } of list) {
    const k = at + '#' + crypto.randomUUID();
    people.push({ k, flat, ...p });
    for (const [m, sum] of p.rents) rents.push({ k, m, sum });
    logs.push({ k, d: `Заселён: ${p.name}, квартира ${flat}, плата ${tg(p.rent)}, депозит ${tg(p.deposit)}` });
    if (paid && paid.amount) {
      pays.push({ k, m: paid.month, sum: paid.amount });
      logs.push({ k, d: `Оплата за ${ruMonth(paid.month)}: ${p.name}, ${tg(paid.amount)} (из списка)` });
    }
  }
  const J = (n) => `json_extract(j.value, '$.${n}')`, from = `FROM json_each(?1) j JOIN homes_people p ON p.created_at = ${J('k')}`;
  const out = [];
  if (flats && flats.length) out.push(env.DB.prepare(`INSERT INTO homes_flats (name, beds, example, created_at) SELECT ${J('name')}, ${J('beds')}, ?2, ?3 FROM json_each(?1) j`).bind(JSON.stringify(flats), isExample ? 1 : 0, at));
  out.push(env.DB.prepare('INSERT INTO homes_people (flat_id, name, phone, parent, parent_phone, deposit, contract, until, moved_in, note, created_at) ' +
    `SELECT f.id, ${['name', 'phone', 'parent', 'parentPhone', 'deposit', 'contract', 'until', 'movedIn', 'note', 'k'].map(J).join(', ')} FROM json_each(?1) j JOIN homes_flats f ON f.name = ${J('flat')} ORDER BY j.key`).bind(JSON.stringify(people)));
  out.push(env.DB.prepare(`INSERT INTO homes_rents (person_id, month, amount) SELECT p.id, ${J('m')}, ${J('sum')} ${from}`).bind(JSON.stringify(rents)));
  if (pays.length) out.push(env.DB.prepare(`INSERT INTO homes_payments (person_id, month, amount, method, paid_on, actor, at) SELECT p.id, ${J('m')}, ${J('sum')}, 'Другое', ?2, ?3, ?4 ${from}`).bind(JSON.stringify(pays), on, actor, at));
  out.push(env.DB.prepare(`INSERT INTO homes_log (at, actor, person_id, detail) SELECT ?2, ?3, p.id, ${J('d')} ${from} ORDER BY j.key`).bind(JSON.stringify(logs), at, actor));
  return out;
}
async function addPerson(env, user, b) {
  const f = await flatOf(env, b.flatId), p = newPerson(b);
  needRoom(f);
  return done(env, insertPeople(env, user, [{ flat: f.name, p }]));
}
// A pasted list: {rows: [{flat, name, phone, rent, deposit, paid}], month}. All rows or none. Unknown flats are created with the given places, never fewer than people.
async function importPeople(env, user, b, example) {
  const rows = Array.isArray(b.rows) ? b.rows : [];
  if (!rows.length || rows.length > 200) H.fail(400, 'В списке должно быть от 1 до 200 жильцов');
  const m = month(b.month, 'Месяц');
  const flats = new Map((await env.DB.prepare("SELECT f.*, (SELECT COUNT(*) FROM homes_people p WHERE p.flat_id = f.id AND p.left_on = '') AS busy FROM homes_flats f").all()).results.map((f) => [f.name.toLowerCase(), f]));
  const list = [], coming = new Map();
  rows.forEach((r, i) => {
    try {
      const flat = H.str(r.flat, 40, 'Квартира');
      if (!flat) H.fail(400, 'не указана квартира');
      const p = newPerson({ ...r, firstMonth: m }), k = flat.toLowerCase();
      if (!r.movedIn) p.movedIn = '';   // unknown for people who already live there
      const c = coming.get(k) || { name: flats.has(k) ? flats.get(k).name : flat, n: 0 };
      c.n++; c.beds = Math.max(c.beds || 0, H.numIn(r.beds || 0, 0, 30, 'Мест', true)); coming.set(k, c);
      list.push({ flat: c.name, p, paid: { month: m, amount: money(r.paid || 0, 'Оплачено') } });
    } catch (e) { if (e && e.message) e.message = `Строка ${i + 1}: ${e.message}`; throw e; }
  });
  const fresh = [];
  for (const [k, c] of coming) {
    const f = flats.get(k);
    if (!f) fresh.push({ name: c.name, beds: Math.max(Math.min(30, c.n + (example ? 1 : 0)), c.beds) });
    else if (f.busy + c.n > f.beds) H.fail(409, `Квартира «${f.name}»: мест ${f.beds}, занято ${f.busy}, а в списке ещё ${c.n}`);
  }
  await done(env, insertPeople(env, user, list, fresh, example));
  return H.json({ ok: true, added: list.length, flats: fresh.length }, 201);
}
const LABEL = { name: 'имя', phone: 'телефон', parent: 'родитель', parent_phone: 'телефон родителя', deposit: 'депозит', contract: 'договор', until: 'договор до', moved_in: 'дата заселения', note: 'заметка' };
async function editPerson(env, user, id, b) {
  const p = await personOf(env, id), set = {}, ch = [], list = [];
  if ('name' in b) { set.name = H.str(b.name, 120, 'Имя'); if (!set.name) H.fail(400, 'Впишите имя жильца'); }
  if ('phone' in b) set.phone = phone(b.phone, 'Телефон');
  if ('parent' in b) set.parent = H.str(b.parent, 120, 'Родитель');
  if ('parentPhone' in b) set.parent_phone = phone(b.parentPhone, 'Телефон родителя');
  if ('deposit' in b) set.deposit = money(b.deposit, 'Депозит');
  if ('contract' in b) set.contract = b.contract ? 1 : 0;
  if ('until' in b) set.until = day(b.until, 'Договор до', true);
  if ('movedIn' in b) set.moved_in = day(b.movedIn, 'Дата заселения', true);
  if ('note' in b) set.note = H.str(b.note, 500, 'Заметка');
  if (set.deposit != null && set.deposit < p.deposit_back) H.fail(400, 'Депозит меньше уже возвращённой суммы');
  for (const k of Object.keys(set)) {
    if (set[k] === p[k]) { delete set[k]; continue; }
    ch.push(k === 'deposit' ? `депозит ${tg(p.deposit)} → ${tg(set.deposit)}` : k === 'contract' ? (set.contract ? 'договор подписан' : 'договор не подписан') : LABEL[k]);
  }
  if ('flatId' in b && Number(b.flatId) !== p.flat_id) {
    const f = await flatOf(env, b.flatId);
    if (!p.left_on) needRoom(f);
    set.flat_id = f.id; ch.push(`квартира ${p.flat} → ${f.name}`);
  }
  if ('rent' in b) {
    const rent = money(b.rent, 'Плата в месяц'), from = month(b.rentFrom, 'Новая плата с месяца');
    const cur = (await env.DB.prepare('SELECT month, amount FROM homes_rents WHERE person_id = ? ORDER BY month').bind(p.id).all()).results;
    if (from < cur[0].month) H.fail(400, `Жилец платит с ${ruMonth(cur[0].month)}, раньше поставить плату нельзя`);
    const was = cur.filter((x) => x.month <= from).pop().amount, later = cur.some((x) => x.month > from);
    if (rent !== was || later) {
      list.push(env.DB.prepare('DELETE FROM homes_rents WHERE person_id = ? AND month >= ?').bind(p.id, from),
        env.DB.prepare('INSERT INTO homes_rents (person_id, month, amount) VALUES (?, ?, ?)').bind(p.id, from, rent));
      ch.push(`плата с ${ruMonth(from)}: ${tg(was)} → ${tg(rent)}`);
    }
  }
  if (!ch.length) return H.json({ ok: true });
  const cols = Object.keys(set);
  if (cols.length) list.push(env.DB.prepare(`UPDATE homes_people SET ${cols.map((c) => c + ' = ?').join(', ')} WHERE id = ?`).bind(...cols.map((c) => set[c]), p.id));
  return done(env, list.concat(log(env, user, p.id, `${p.name}: ${ch.join(', ')}`)));
}
async function leave(env, user, id, b) {
  const p = await personOf(env, id);
  if (p.left_on) H.fail(409, 'Выезд уже отмечен');
  const on = day(b.leftOn, 'Дата выезда'), back = money(b.depositBack || 0, 'Возвращено депозита'), why = H.str(b.note, 300, 'Причина');
  if (on < p.moved_in) H.fail(400, 'Дата выезда раньше даты заселения');
  if (on > today()) H.fail(400, 'Отметьте выезд в тот день, когда жилец съехал: до этого место занято');
  if (back > p.deposit) H.fail(400, `Депозит был ${tg(p.deposit)}, вернуть больше нельзя`);
  return done(env, [env.DB.prepare('UPDATE homes_people SET left_on = ?, deposit_back = ?, left_note = ? WHERE id = ?').bind(on, back, why, p.id),
    log(env, user, p.id, `Выехал: ${p.name}, квартира ${p.flat}, ${ru(on)}. Депозит: возвращено ${tg(back)}, удержано ${tg(p.deposit - back)}${why ? '. ' + why : ''}`)]);
}
async function comeBack(env, user, id) {
  const p = await personOf(env, id);
  if (!p.left_on) return H.json({ ok: true });
  needRoom(await flatOf(env, p.flat_id));
  return done(env, [env.DB.prepare("UPDATE homes_people SET left_on = '', deposit_back = 0, left_note = '' WHERE id = ?").bind(p.id), log(env, user, p.id, `Выезд отменён: ${p.name}`)]);
}
// Only the owner, and only a resident entered by mistake: without payments.
async function dropPerson(env, user, id) {
  H.requireAdmin(user);
  const p = await personOf(env, id);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM homes_payments WHERE person_id = ?').bind(p.id).first();
  if (n.n) H.fail(409, 'У жильца есть оплаты, удалить нельзя. Отметьте выезд, история сохранится.');
  return done(env, [env.DB.prepare('DELETE FROM homes_rents WHERE person_id = ?').bind(p.id), env.DB.prepare('DELETE FROM homes_people WHERE id = ?').bind(p.id), log(env, user, p.id, `Удалён ошибочно внесённый жилец: ${p.name}`)]);
}

/* ---------- payments ---------- */
async function pay(env, user, id, b) {
  const p = await personOf(env, id), m = month(b.month, 'За месяц'), amount = H.numIn(b.amount, 1, 5000000, 'Сумма', true);
  const method = METHODS.includes(b.method) ? b.method : H.fail(400, 'Выберите, как оплатили');
  const on = day(b.paidOn, 'Дата оплаты');
  if (on > today()) H.fail(400, 'Дата оплаты ещё не наступила');
  // `seen` = what the page showed as paid for this month: if someone else marked a payment meanwhile, nothing is added twice.
  const seen = H.numIn(b.seen, 0, 1e9, 'Уже оплачено', true);
  const r = await env.DB.prepare('INSERT INTO homes_payments (person_id, month, amount, method, paid_on, actor, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 ' +
    "WHERE (SELECT COALESCE(SUM(amount), 0) FROM homes_payments WHERE person_id = ?1 AND month = ?2 AND void_at = '') = ?8")
    .bind(p.id, m, amount, method, on, user.name || user.email, now(), seen).run();
  if (!r.meta.changes) {
    const x = await env.DB.prepare("SELECT actor, amount FROM homes_payments WHERE person_id = ? AND month = ? ORDER BY id DESC LIMIT 1").bind(p.id, m).first();
    H.fail(409, x ? `За этот месяц оплату уже изменили: ${x.actor}, ${tg(x.amount)}. Проверьте карточку жильца.` : 'Данные изменились, откройте карточку ещё раз');
  }
  return done(env, [log(env, user, p.id, `Оплата: ${p.name}, за ${ruMonth(m)}, ${tg(amount)}, ${method}, ${ru(on)}`)]);
}
async function cancelPay(env, user, id, b) {
  const x = await env.DB.prepare('SELECT y.*, p.name FROM homes_payments y JOIN homes_people p ON p.id = y.person_id WHERE y.id = ?').bind(Number(id) || 0).first();
  if (!x) H.fail(404, 'Оплата не найдена');
  if (x.void_at) H.fail(409, 'Эта оплата уже отменена');
  const why = H.str(b.note, 200, 'Причина');
  if (!why) H.fail(400, 'Напишите, почему отменяете оплату');
  return done(env, [env.DB.prepare("UPDATE homes_payments SET void_at = ?, void_by = ?, void_note = ? WHERE id = ? AND void_at = ''").bind(now(), user.name || user.email, why, x.id),
    log(env, user, x.person_id, `ОТМЕНА оплаты: ${x.name}, за ${ruMonth(x.month)}, ${tg(x.amount)}. Причина: ${why}`)]);
}

/* ---------- example ---------- */
async function example(env, user, b) {
  H.requireAdmin(user);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM homes_flats').first();
  if (n.n) H.fail(409, 'Пример можно показать только в пустом разделе');
  const r = (flat, name, paid, rent = 60000) => ({ flat, name, phone: '', rent, deposit: 30000, paid });
  return importPeople(env, user, { month: b.month, rows: [r('Пример 1', 'Айдана (пример)', 60000), r('Пример 1', 'Мадина (пример)', 0), r('Пример 2', 'Ерасыл (пример)', 60000), r('Пример 2', 'Тимур (пример)', 40000), r('Пример 3', 'Аружан (пример)', 0)] }, true);
}
async function dropExample(env, user) {
  H.requireAdmin(user);
  const flats = 'SELECT id FROM homes_flats WHERE example = 1', people = `SELECT id FROM homes_people WHERE flat_id IN (${flats})`;
  return done(env, [
    env.DB.prepare(`DELETE FROM homes_payments WHERE person_id IN (${people})`), env.DB.prepare(`DELETE FROM homes_rents WHERE person_id IN (${people})`),
    env.DB.prepare(`DELETE FROM homes_log WHERE person_id IN (${people})`), env.DB.prepare(`DELETE FROM homes_people WHERE flat_id IN (${flats})`),
    env.DB.prepare('DELETE FROM homes_flats WHERE example = 1')
  ]);
}

/* ---------- routes ---------- */
export async function api(req, env, url, user) {
  const p = url.pathname, m = req.method;
  if (p !== '/api/homes' && !p.startsWith('/api/homes/')) return null;
  if (user.role !== 'admin' && !user.homes_only) H.fail(403, 'Нет доступа');
  if (p === '/api/homes' && m === 'GET') return read(env, url);
  const b = await H.readJson(req);
  let t;
  if (p === '/api/homes/flats' && m === 'POST') return addFlats(env, user, b);
  if ((t = p.match(/^\/api\/homes\/flats\/(\d+)$/))) { if (m === 'PATCH') return editFlat(env, user, t[1], b); if (m === 'DELETE') return dropFlat(env, user, t[1]); }
  if (p === '/api/homes/people' && m === 'POST') return addPerson(env, user, b);
  if (p === '/api/homes/import' && m === 'POST') return importPeople(env, user, b);
  if ((t = p.match(/^\/api\/homes\/people\/(\d+)$/))) { if (m === 'PATCH') return editPerson(env, user, t[1], b); if (m === 'DELETE') return dropPerson(env, user, t[1]); }
  if ((t = p.match(/^\/api\/homes\/people\/(\d+)\/(pay|leave|back)$/)) && m === 'POST') return t[2] === 'pay' ? pay(env, user, t[1], b) : t[2] === 'leave' ? leave(env, user, t[1], b) : comeBack(env, user, t[1]);
  if ((t = p.match(/^\/api\/homes\/payments\/(\d+)\/cancel$/)) && m === 'POST') return cancelPay(env, user, t[1], b);
  if (p === '/api/homes/example') { if (m === 'POST') return example(env, user, b); if (m === 'DELETE') return dropExample(env, user); }
  H.fail(404, 'Не найдено');
}
