// Two WhatsApp phones in one CRM (migration 0012). The database gets rows of a one-phone installation BEFORE the migration.
// Run: node --test test/two_phones.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../src');
const MIG = path.join(__dirname, '../migrations');
let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed (npm i wrangler@3.114.17)';

const ORIGIN = 'http://crm.test';
const OLD_TOKEN = 'old-installation-key-0123456789abcdefghij';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const P1 = '77011110001', P2 = '77011110002', P3 = '77011110003';
const CLIENT = '77011115555', CLIENT2 = '77011116666';
let mf, db, cookie, token2 = '', oldRow;

async function apply(files) {
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIG, f), 'utf8').replace(/--[^\n]*/g, '');
    for (const st of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(st).run();
  }
}

before(async () => {
  if (!Miniflare) return;
  mf = new Miniflare({
    modules: ['worker.js', 'wa.js', 'source.js', 'extract.js', 'fx.js', 'connector_script.js', 'connector_windows.js', 'clients.js', 'agent.js', 'agent_media.js', 'agent_follow.js', 'agent_texts.js', 'homes.js', 'notify.js', 'report.js'].map((f) => ({ type: 'ESModule', path: f, contents: fs.readFileSync(path.join(SRC, f), 'utf8') })),
    compatibilityDate: '2025-01-15', d1Databases: { DB: 'two-phones' }, bindings: { CRM_API_KEY: 'test-api-key-0123456789' }
  });
  db = await mf.getD1Database('DB');
  const all = fs.readdirSync(MIG).sort();
  await apply(all.filter((f) => f < '0012'));
  const ts = '2026-10-01T10:00:00.000Z';
  await db.prepare("UPDATE connector SET token_hash = ?, token_created_at = ?, state = 'open', phone = ?, name = 'Bikas', version = '1.0.0+abc', last_seen_at = ?, instance = 'oldinst1', command_id = 'c1', last_error = 'x', last_error_at = ? WHERE id = 1")
    .bind(sha(OLD_TOKEN), ts, P1, ts, ts).run();
  await db.prepare("INSERT INTO wa_numbers (id, phone, label, status, connection, is_current, note, created_at, updated_at) VALUES (1, ?, '', 'active', 'qr', 1, '', ?, ?)").bind(P1, ts, ts).run();
  await db.prepare("INSERT INTO contacts (id, channel, ext_id, phone, name, number_id, first_message_at, last_inbound_at, last_message_at, created_at, updated_at) VALUES (1, 'whatsapp', ?, ?, 'Клиент', 1, ?, ?, ?, ?, ?)")
    .bind(CLIENT, CLIENT, ts, ts, ts, ts, ts).run();
  await db.prepare("INSERT INTO messages (contact_id, direction, number_id, ext_msg_id, type, body, status, ts, created_at) VALUES (1, 'in', 1, 'OLD1', 'text', 'Привет', 'received', ?, ?)").bind(ts, ts).run();
  oldRow = await db.prepare('SELECT * FROM connector WHERE id = 1').first();
  await apply(all.filter((f) => f >= '0012'));

  let r = await mf.dispatchFetch(ORIGIN + '/api/bootstrap', { method: 'POST', headers: { 'X-Api-Key': 'test-api-key-0123456789', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.kz', name: 'Админ', password: 'long-password-123' }) });
  assert.equal(r.status, 201);
  r = await mf.dispatchFetch(ORIGIN + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: 'a@b.kz', password: 'long-password-123' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { if (mf) await mf.dispose(); });

const admin = (method, p, body) => mf.dispatchFetch(ORIGIN + p, {
  method, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body)
});
const conn = (token, method, p, body) => mf.dispatchFetch(ORIGIN + p, {
  method, headers: Object.assign({ Authorization: 'Bearer ' + token }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
  body: body === undefined ? undefined : JSON.stringify(body)
});
const one = (body) => conn(OLD_TOKEN, 'POST', '/api/connector/state', body);
const two = (body) => conn(token2, 'POST', '/api/connector/state', body);
const poll = async (token) => (await (await conn(token, 'GET', '/api/connector/outbox?ready=1')).json());
const servers = async () => (await (await admin('GET', '/api/wa-server')).json()).servers;
const numbers = async () => (await db.prepare('SELECT * FROM wa_numbers ORDER BY id').all()).results;
const numOf = async (phone) => db.prepare('SELECT * FROM wa_numbers WHERE phone = ?').bind(phone).first();
const contact = (ext) => db.prepare("SELECT * FROM contacts WHERE channel = 'whatsapp' AND ext_id = ?").bind(ext).first();
const open = (who, phone) => who({ state: 'open', phone, name: 'Bikas', version: '1.0.0' });
let seq = 0;
const inbound = (token, numberPhone, waId, at, extra) => conn(token, 'POST', '/api/connector/events', { events: [Object.assign({ kind: 'message', numberPhone, waId, profileName: 'Клиент', msg: { id: 'M' + (++seq), ts: at, type: 'text', body: 'Сообщение ' + seq } }, extra)] });
const T = (min) => Math.floor(Date.parse('2026-10-02T00:00:00Z') / 1000) + min * 60;
const send = (cid, text) => admin('POST', `/api/chats/${cid}/send`, { text });

test('migration keeps row 1 exactly, adds an empty row 2; the old key keeps working', { skip }, async () => {
  const rows = (await db.prepare('SELECT * FROM connector ORDER BY id').all()).results;
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], oldRow);
  assert.deepEqual([rows[1].id, rows[1].token_hash, rows[1].phone, rows[1].state], [2, '', '', '']);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM messages').first()).n, 1);
  assert.equal((await conn(OLD_TOKEN, 'GET', '/api/connector/outbox?ready=0')).status, 200);
  assert.equal((await one({ state: 'open', phone: P1, name: 'Bikas', lastError: '' })).status, 200);
  const g = await (await admin('GET', '/api/wa-server')).json();
  assert.equal(g.server.phone, P1);
  assert.equal(g.servers.length, 2);
  await assert.rejects(db.prepare('INSERT INTO connector (id) VALUES (3)').run());
});

test('a key for phone 2: own installer file, key 1 untouched, wrong keys refused', { skip }, async () => {
  const before1 = await db.prepare('SELECT * FROM connector WHERE id = 1').first();
  const r = await admin('POST', '/api/wa-server/windows-installer', { slot: 2 });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /filename="BikasWhatsApp2-setup\.cmd"/);
  const body = await r.text();
  assert.match(body, /\r\n\$Slot = 2\r\n/);
  assert.ok(!body.includes('$Slot = 1'));
  token2 = body.match(/\$Token = '([A-Za-z0-9_-]+)'/)[1];
  assert.deepEqual(await db.prepare('SELECT * FROM connector WHERE id = 1').first(), before1);
  assert.equal((await conn(OLD_TOKEN, 'GET', '/api/connector/outbox?ready=0')).status, 200);
  assert.equal((await conn(token2, 'GET', '/api/connector/outbox?ready=0')).status, 200);
  assert.equal((await conn('z'.repeat(43), 'GET', '/api/connector/outbox?ready=0')).status, 401);
  assert.equal((await admin('POST', '/api/wa-server/key', { slot: 3 })).status, 400);
  assert.equal((await (await admin('GET', '/api/me')).json()).waConnected, true);
});

test('phone 2 shows its QR and opens without touching phone 1', { skip }, async () => {
  const QR = 'data:image/png;base64,iVBORw0KGgo=';
  await two({ state: 'qr', qr: QR });
  let s = await servers();
  assert.deepEqual([s[0].state, s[0].qr, s[1].state, s[1].qr], ['open', '', 'qr', QR]);
  await send(1, 'ждёт первого телефона');
  await open(two, P2);
  const n1 = await numOf(P1), n2 = await numOf(P2);
  assert.deepEqual([n1.connection, n1.is_current, n2.connection, n2.is_current], ['qr', 1, 'qr', 0]);
  assert.equal((await db.prepare("SELECT status FROM outbox ORDER BY id DESC LIMIT 1").first()).status, 'queued', 'phone 1 queue is not failed');
  // heartbeats of both change nothing in the numbers
  const snap = await numbers();
  await db.prepare("UPDATE wa_numbers SET updated_at = 'fixed'").run();
  await open(one, P1); await open(two, P2); await open(one, P1);
  assert.deepEqual((await numbers()).map((n) => [n.connection, n.is_current, n.updated_at]), snap.map((n) => [n.connection, n.is_current, 'fixed']));
  s = await servers();
  assert.deepEqual([s[0].phone, s[1].phone, s[0].lastError, s[1].lastError], [P1, P2, '', '']);
});

test('two programs polling at once: each gets only its own messages', { skip }, async () => {
  await inbound(token2, P2, CLIENT2, T(1));
  const c2 = await contact(CLIENT2);
  assert.equal(c2.number_id, (await numOf(P2)).id);
  assert.equal((await send(c2.id, 'ответ со второго')).status, 200);
  const [a, b] = await Promise.all([poll(OLD_TOKEN), poll(token2)]);
  assert.deepEqual(a.items.map((i) => i.text), ['ждёт первого телефона']);
  assert.deepEqual(b.items.map((i) => i.text), ['ответ со второго']);
  for (const [t, items] of [[OLD_TOKEN, a.items], [token2, b.items]]) await conn(t, 'POST', '/api/connector/ack', { id: items[0].id, ok: true, extMsgId: 'S' + items[0].id });
  assert.deepEqual([(await poll(OLD_TOKEN)).items, (await poll(token2)).items], [[], []]);
});

test('one client writing to both phones stays one chat; the reply leaves through the last one written to', { skip }, async () => {
  await inbound(token2, P2, CLIENT, T(10));
  let c = await contact(CLIENT);
  assert.equal(c.number_id, (await numOf(P2)).id);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE ext_id = ?').bind(CLIENT).first()).n, 1);
  await inbound(OLD_TOKEN, P1, CLIENT, T(20));
  assert.equal((await contact(CLIENT)).number_id, 1);
  // a delayed older message of phone 2 does not move the chat back
  await inbound(token2, P2, CLIENT, T(15));
  assert.equal((await contact(CLIENT)).number_id, 1);
  // neither does an echo of what was typed on the other phone
  await inbound(token2, P2, CLIENT, T(30), { kind: 'echo' });
  assert.equal((await contact(CLIENT)).number_id, 1);
  // nor the history import of phone 2
  await conn(token2, 'POST', '/api/connector/events', { events: [
    { kind: 'history', numberPhone: P2, waId: CLIENT, msg: { id: 'H1', ts: T(-500), type: 'text', body: 'старое' } },
    { kind: 'history', numberPhone: P2, waId: CLIENT, msg: { id: 'H2', ts: T(40), type: 'text', body: 'позже' } }
  ] });
  assert.equal((await contact(CLIENT)).number_id, 1);
});

test('«Отвечать с»: list and chat name both phones, the choice changes the sending number', { skip }, async () => {
  c = await contact(CLIENT);
  const list = await (await admin('GET', '/api/chats')).json();
  assert.deepEqual(list.phones.map((p) => [p.slot, p.phone, p.problem]), [[1, P1, ''], [2, P2, '']]);
  const n2 = await numOf(P2);
  assert.equal((await admin('POST', `/api/chats/${c.id}/number`, { numberId: 999 })).status, 404);
  assert.equal((await admin('POST', `/api/chats/${c.id}/number`, { numberId: n2.id })).status, 200);
  const t = await (await admin('GET', `/api/chats/${c.id}`)).json();
  assert.equal(t.chat.numberId, n2.id);
  assert.equal(t.phones.length, 2);
  await send(c.id, 'по выбору со второго');
  assert.deepEqual((await poll(OLD_TOKEN)).items.filter((i) => i.type !== 'history'), []);
  const got = (await poll(token2)).items.filter((i) => i.type !== 'history');
  assert.deepEqual(got.map((i) => i.text), ['по выбору со второго']);
  await conn(token2, 'POST', '/api/connector/ack', { id: got[0].id, ok: true, extMsgId: 'S-choice' });
});
let c;

test('a ban of phone 2 is reported, nothing moves to phone 1 by itself, the choice of the banned phone is refused', { skip }, async () => {
  await two({ state: 'banned' });
  const s = await servers();
  assert.deepEqual([s[0].problem, s[1].problem], ['', 'banned']);
  c = await contact(CLIENT);
  const n2 = await numOf(P2);
  assert.equal(c.number_id, n2.id);
  await send(c.id, 'ждёт заблокированного');
  assert.equal((await contact(CLIENT)).number_id, n2.id);
  assert.deepEqual((await poll(OLD_TOKEN)).items.filter((i) => i.type !== 'history'), [], 'phone 1 never takes it');
  assert.equal((await admin('POST', `/api/chats/${c.id}/number`, { numberId: n2.id })).status, 409);
  assert.equal((await admin('POST', `/api/chats/${c.id}/number`, { numberId: 1 })).status, 200);
  await send(c.id, 'теперь с первого');
  assert.deepEqual((await poll(OLD_TOKEN)).items.filter((i) => i.type !== 'history').map((i) => i.text), ['теперь с первого']);
  assert.equal((await (await admin('GET', '/api/chats')).json()).phones[1].problem, 'banned');
});

test('relink of phone 2 touches only its own number and queue; the current number stays', { skip }, async () => {
  await open(two, P2);
  await inbound(OLD_TOKEN, P1, CLIENT, T(60));
  c = await contact(CLIENT);
  await send(c.id, 'очередь первого');
  const c2 = await contact(CLIENT2);
  await send(c2.id, 'очередь второго');
  assert.equal((await admin('POST', '/api/wa-server/relink', { slot: 2 })).status, 200);
  assert.equal((await poll(token2)).command, 'relink');
  assert.equal((await poll(OLD_TOKEN)).command, null);
  await two({ state: 'relinking', commandId: (await db.prepare('SELECT command_id FROM connector WHERE id = 2').first()).command_id });
  await open(two, P3);
  const n1 = await numOf(P1), n2 = await numOf(P2), n3 = await numOf(P3);
  assert.deepEqual([n1.connection, n1.is_current], ['qr', 1]);
  assert.deepEqual([n2.connection, n2.is_current], ['', 0]);
  assert.deepEqual([n3.connection, n3.is_current], ['qr', 0]);
  const st = (t) => db.prepare('SELECT status FROM outbox WHERE text = ?').bind(t).first('status');
  assert.equal(await st('очередь второго'), 'failed');
  assert.notEqual(await st('очередь первого'), 'failed');
  assert.equal((await db.prepare('SELECT switch_on_open FROM connector WHERE id = 2').first()).switch_on_open, 0);
});

test('relink of phone 1 while its number is current moves the links to its new number, phone 2 is not touched', { skip }, async () => {
  assert.equal((await admin('POST', '/api/wa-server/relink', {})).status, 200);
  await one({ state: 'relinking', commandId: (await db.prepare('SELECT command_id FROM connector WHERE id = 1').first()).command_id });
  await open(one, P2);
  const n1 = await numOf(P1), n2 = await numOf(P2), n3 = await numOf(P3);
  assert.deepEqual([n1.connection, n1.is_current, n2.connection, n2.is_current, n3.connection, n3.is_current], ['', 0, 'qr', 1, 'qr', 0]);
});

test('the same phone in both programs: the first keeps it, the second is stopped with a Russian explanation', { skip }, async () => {
  await open(two, P2);
  let s = await servers();
  assert.deepEqual([s[0].phone, s[1].phone], [P2, '']);
  assert.match(s[1].lastError, /^Этот номер \(\+77011110002\) уже подключён как «Телефон 1»/);
  assert.equal((await numOf(P3)).connection, '', 'the number phone 2 had before is not connected any more');
  assert.equal((await numOf(P2)).connection, 'qr');
  // a heartbeat with an empty lastError keeps the explanation and writes nothing new
  const at = await db.prepare('SELECT last_error_at FROM connector WHERE id = 2').first('last_error_at');
  await two({ state: 'open', phone: P2, lastError: '' });
  assert.equal(await db.prepare('SELECT last_error_at FROM connector WHERE id = 2').first('last_error_at'), at);
  await open(one, P2);
  s = await servers();
  assert.deepEqual([s[0].phone, s[0].lastError, s[1].phone], [P2, '', '']);
  // only phone 1 can be handed a message of that number
  c = await contact(CLIENT);
  await admin('POST', `/api/chats/${c.id}/number`, { numberId: (await numOf(P2)).id });
  await send(c.id, 'только один раз');
  assert.deepEqual((await poll(token2)).items, []);
  assert.ok((await poll(OLD_TOKEN)).items.some((i) => i.text === 'только один раз'));
  // another phone scanned into slot 2: the explanation goes away
  await two({ state: 'open', phone: P3 });
  s = await servers();
  assert.deepEqual([s[1].phone, s[1].lastError], [P3, '']);
});

test('history request with two phones is anchored on a message of the phone that is asked', { skip }, async () => {
  await inbound(token2, P3, '77011117777', T(100));
  const x = await contact('77011117777');
  await db.prepare("INSERT INTO messages (contact_id, direction, number_id, ext_msg_id, type, body, status, ts, created_at) VALUES (?, 'in', 1, 'OTHERPHONE', 'text', 'x', 'received', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')").bind(x.id).run();
  await db.prepare("UPDATE contacts SET history_requested_at = '', history_done = 0 WHERE id = ?").bind(x.id).run();
  await db.prepare('DELETE FROM outbox WHERE contact_id = ?').bind(x.id).run();
  const hr = await admin('POST', `/api/chats/${x.id}/older`, {});
  assert.equal(hr.status, 200, await hr.clone().text());
  const o = await db.prepare("SELECT text FROM outbox WHERE contact_id = ? AND type = 'history'").bind(x.id).first();
  assert.notEqual(JSON.parse(o.text).oldest.id, 'OTHERPHONE');
});

test('full history: only for phone 2, the mark reaches the connector and is acknowledged; the ordinary reload has no mark', { skip }, async () => {
  assert.equal((await admin('POST', '/api/wa-server/reload-history', { slot: 1, full: true })).status, 400);
  const go = async (body) => {
    assert.equal((await admin('POST', '/api/wa-server/reload-history', body)).status, 200);
    const url = '/api/connector/outbox?ready=0&instance=ffff2222';
    const o = await (await conn(token2, 'GET', url)).json();
    await conn(token2, 'POST', '/api/connector/state', { state: 'relinking', commandId: o.commandId, instance: 'ffff2222' });
    assert.equal((await db.prepare('SELECT pending_command FROM connector WHERE id = 2').first()).pending_command, '');
    return o;
  };
  assert.deepEqual([(await go({ slot: 2, full: true })).full, (await go({ slot: 2 })).full], [true, false]);
  await conn(token2, 'POST', '/api/connector/state', { state: 'open', phone: P3, instance: 'ffff2222' });
});

test('the list shows one phone at a time and opens older pages; «Сверить телефоны» has counts only', { skip }, async () => {
  const get = async (qs) => (await admin('GET', '/api/chats' + qs)).json();
  const phones = (await get('')).phones;
  const n2 = phones.find((x) => x.slot === 2), n1 = phones.find((x) => x.slot === 1);
  assert.ok(n1 && n2, JSON.stringify(phones));
  const ts = (i) => new Date(Date.UTC(2025, 0, 1) + i * 1000).toISOString();
  const add = (i, nid) => db.prepare("INSERT INTO contacts (channel, ext_id, phone, name, number_id, first_message_at, last_message_at, created_at, updated_at) VALUES ('whatsapp', ?1, ?1, ?2, ?3, ?4, ?4, ?4, ?4)").bind('7702' + String(i).padStart(7, '0'), 'П' + i, nid, ts(i >> 1));
  await db.batch(Array.from({ length: 700 }, (_, i) => add(i, i % 7 ? n1.numberId : n2.numberId)));
  const two = await get('?phone=2');
  assert.ok(two.chats.length >= 100 && two.chats.every((c) => c.numberId === n2.numberId) && two.more === false);
  assert.ok((await get('?phone=1')).chats.every((c) => c.numberId === n1.numberId));
  const first = await get('?filter=all');
  assert.deepEqual([first.chats.length, first.more], [500, true]);
  const last = first.chats[499];
  const next = await get(`?filter=all&before=${encodeURIComponent(last.lastAt)}&beforeId=${last.id}`);
  const ids = new Set(first.chats.concat(next.chats).map((c) => c.id));
  const total = (await db.prepare('SELECT COUNT(*) AS n FROM contacts').first()).n;
  assert.deepEqual([ids.size, first.chats.length + next.chats.length, next.more], [total, total, false], 'no gaps, no repeats');
  const plan = await db.prepare('EXPLAIN QUERY PLAN SELECT * FROM contacts c WHERE c.number_id = 1 ORDER BY c.last_message_at DESC, c.id DESC LIMIT 500').all();
  assert.match(JSON.stringify(plan.results), /idx_contacts_number/);

  assert.equal((await mf.dispatchFetch(ORIGIN + '/api/wa-server/phones')).status, 401);
  const d = (await (await admin('GET', '/api/wa-server/phones')).json()).report;
  assert.equal(d.chats, total);
  assert.equal(d.phones[1].chats, two.chats.length);
  assert.ok(!/\d{10,}/.test(JSON.stringify(d).replace(/[a-f0-9]{12}/g, '')), JSON.stringify(d));
});
