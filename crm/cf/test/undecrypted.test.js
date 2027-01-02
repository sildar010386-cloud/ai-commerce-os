// A WhatsApp message the connector could not decrypt, and chats that reach the CRM only through history although they are new.
// Worker API on a local D1 via miniflare (skipped when it is not installed). Run: node --test test/*.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '../src');
let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed (npm i wrangler@3.114.17)';

const ORIGIN = 'http://crm.test';
let mf, db, cookie;

before(async () => {
  if (!Miniflare) return;
  mf = new Miniflare({
    modules: ['worker.js', 'wa.js', 'source.js', 'extract.js', 'fx.js', 'connector_script.js', 'connector_windows.js', 'clients.js', 'agent.js', 'agent_media.js', 'agent_follow.js', 'agent_texts.js', 'homes.js', 'notify.js', 'report.js'].map((f) => ({ type: 'ESModule', path: f, contents: fs.readFileSync(path.join(SRC, f), 'utf8') })),
    compatibilityDate: '2025-01-15', d1Databases: { DB: 'testdb' }, bindings: { CRM_API_KEY: 'test-api-key-0123456789' }
  });
  db = await mf.getD1Database('DB');
  const dir = path.join(__dirname, '../migrations');
  for (const f of fs.readdirSync(dir).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '');
    for (const st of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(st).run();
  }
  let r = await mf.dispatchFetch(ORIGIN + '/api/bootstrap', { method: 'POST', headers: { 'X-Api-Key': 'test-api-key-0123456789', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.kz', name: 'Админ', password: 'long-password-123' }) });
  assert.equal(r.status, 201);
  r = await mf.dispatchFetch(ORIGIN + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ email: 'a@b.kz', password: 'long-password-123' }) });
  assert.equal(r.status, 200);
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { if (mf) await mf.dispose(); });

const admin = (method, p, body) => mf.dispatchFetch(ORIGIN + p, {
  method, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body)
});
let TOKEN = '';
const conn = (method, p, body, token) => mf.dispatchFetch(ORIGIN + p, {
  method, headers: Object.assign({ Authorization: 'Bearer ' + (token === undefined ? TOKEN : token) }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
  body: body === undefined ? undefined : JSON.stringify(body)
});
const j = async (r) => r.json();
const b64 = (s) => Buffer.from(s).toString('base64');
const QR = 'data:image/png;base64,iVBORw0KGgo=';
const ev = (o) => Object.assign({ kind: 'message', numberPhone: '77011112233', waId: '77019998877', profileName: 'Клиент' }, o);


const NOTE = 'Сообщение не расшифровалось — откройте этот чат на телефоне';
const contactOf = (waId) => db.prepare("SELECT * FROM contacts WHERE channel = 'whatsapp' AND ext_id = ?").bind(waId).first();
const msgOf = (id) => db.prepare('SELECT * FROM messages WHERE ext_msg_id = ?').bind(id).first();

test('undecryptable first message: the chat appears at once (unread, organic for now); the real message replaces the note and decides the source', { skip }, async () => {
  TOKEN = (await j(await admin('POST', '/api/wa-server/key', {}))).script.match(/CONNECTOR_TOKEN=(\S+)/)[1];
  await db.prepare("INSERT INTO target_texts (product_name, code, text, active, created_at, updated_at) VALUES ('Отпариватель', 'A1', 'Здравствуйте, хочу заказать отпариватель', 1, '2026-01-01', '2026-01-01')").run();
  const nowS = Math.floor(Date.now() / 1000);
  let r = await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550010', profileName: 'Гульнар', msg: { id: 'U1', ts: nowS - 60, type: 'other', body: 'anything', undecrypted: true } })] });
  assert.equal(r.status, 200, await r.text());
  let c = await contactOf('77015550010');
  assert.equal(c.traffic, 'organic');
  assert.equal(c.unread, 1);
  assert.equal(c.name, 'Гульнар');
  assert.equal((await msgOf('U1')).body, NOTE);
  // a repeat of the placeholder changes nothing
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550010', msg: { id: 'U1', ts: nowS - 60, type: 'other', undecrypted: true } })] });
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM messages WHERE ext_msg_id = 'U1'").first()).n, 1);
  // WhatsApp delivers it again, decrypted: the text replaces the note, the pre-filled ad text makes it a target client
  r = await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550010', msg: { id: 'U1', ts: nowS - 60, type: 'text', body: 'Здравствуйте, хочу заказать отпариватель' } })] });
  assert.equal(r.status, 200);
  const m = await msgOf('U1');
  assert.equal(m.type, 'text');
  assert.equal(m.body, 'Здравствуйте, хочу заказать отпариватель');
  c = await contactOf('77015550010');
  assert.equal(c.traffic, 'target');
  assert.equal(c.target_code, 'A1');
  assert.equal(c.last_preview, 'Здравствуйте, хочу заказать отпариватель');
  assert.equal(c.unread, 1, 'still one unread message, not two');
  // a real message is never overwritten by a placeholder with the same id
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550010', msg: { id: 'U1', ts: nowS - 60, type: 'other', undecrypted: true } })] });
  assert.equal((await msgOf('U1')).body, 'Здравствуйте, хочу заказать отпариватель');
  // a source set by hand is never changed
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550011', msg: { id: 'U2', ts: nowS - 50, type: 'other', undecrypted: true } })] });
  await db.prepare("UPDATE contacts SET source_manual = 1 WHERE ext_id = '77015550011'").run();
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550011', msg: { id: 'U2', ts: nowS - 50, type: 'text', body: 'Здравствуйте, хочу заказать отпариватель' } })] });
  assert.equal((await contactOf('77015550011')).traffic, 'organic');
  assert.equal((await msgOf('U2')).type, 'text');
});

test('history brings the real content of a placeholder; a chat that STARTED within 72 h and reached the CRM through history is a new client', { skip }, async () => {
  const nowS = Math.floor(Date.now() / 1000);
  const H = (waId, id, ts, o) => Object.assign({ kind: 'history', numberPhone: '77011112233', waId, profileName: '', direction: 'in', msg: { id, ts, type: 'text', body: 'старое ' + id } }, o);
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '77015550020', msg: { id: 'U3', ts: nowS - 300, type: 'other', undecrypted: true } })] });
  let r = await conn('POST', '/api/connector/events', { events: [
    H('77015550020', 'U3', nowS - 300, { msg: { id: 'U3', ts: nowS - 300, type: 'text', body: 'Сколько стоит?' } }),
    // missed overnight: first message 8 h ago, the client wrote last -> target + unread
    H('77015550030', 'N1', nowS - 8 * 3600, { profileName: 'Айжан', msg: { id: 'N1', ts: nowS - 8 * 3600, type: 'text', body: 'Здравствуйте, хочу заказать отпариватель' } }),
    // missed, organic, we already answered from the phone -> organic, not unread
    H('77015550031', 'N2', nowS - 6 * 3600, { msg: { id: 'N2', ts: nowS - 6 * 3600, type: 'text', body: 'Добрый вечер, есть доставка?' } }),
    H('77015550031', 'N3', nowS - 5 * 3600, { direction: 'out', msg: { id: 'N3', ts: nowS - 5 * 3600, type: 'text', body: 'Да' } }),
    // an old client: first message 10 days ago -> stays «Старый»
    H('77015550032', 'O1', nowS - 10 * 86400),
    H('77015550032', 'O2', nowS - 3600)
  ] });
  assert.equal(r.status, 200, await r.text());
  assert.equal((await msgOf('U3')).body, 'Сколько стоит?');
  let c = await contactOf('77015550030');
  assert.equal(c.traffic, 'target'); assert.equal(c.target_code, 'A1'); assert.equal(c.unread, 1); assert.equal(c.name, 'Айжан');
  c = await contactOf('77015550031');
  assert.equal(c.traffic, 'organic'); assert.equal(c.unread, 0);
  c = await contactOf('77015550032');
  assert.equal(c.traffic, 'old'); assert.equal(c.unread, 0);
  // the same history again (re-import) does not touch chats that already exist, even after the owner changed them
  await db.prepare("UPDATE contacts SET unread = 0 WHERE ext_id = '77015550030'").run();
  await db.prepare("UPDATE contacts SET traffic = 'old' WHERE ext_id = '77015550031'").run();
  r = await conn('POST', '/api/connector/events', { events: [H('77015550030', 'N1', nowS - 8 * 3600, { msg: { id: 'N1', ts: nowS - 8 * 3600, type: 'text', body: 'Здравствуйте, хочу заказать отпариватель' } }), H('77015550031', 'N2', nowS - 6 * 3600)] });
  assert.equal(r.status, 200);
  assert.equal((await contactOf('77015550030')).unread, 0);
  assert.equal((await contactOf('77015550031')).traffic, 'old');
});

test('«Обращения»: who wrote in the period — new clients by source, returning clients; not those who only got our message', { skip }, async () => {
  const nowS = Math.floor(Date.now() / 1000);
  const T = (waId, id, ago, o) => ev(Object.assign({ waId, msg: { id, ts: nowS - ago, type: 'text', body: 'привет ' + id } }, o));
  await db.prepare('DELETE FROM messages').run();
  await db.prepare('DELETE FROM contacts').run();
  await conn('POST', '/api/connector/events', { events: [
    T('77020000001', 'Q1', 60, { msg: { id: 'Q1', ts: nowS - 60, type: 'text', body: 'Здравствуйте, хочу заказать отпариватель' } }),   // target, today
    T('77020000002', 'Q2', 120),                                                                                                        // organic, today
    T('77020000003', 'Q3', 10 * 86400),                                                                                                 // wrote 10 days ago...
    T('77020000003', 'Q4', 30),                                                                                                         // ...and again today: returning
    T('77020000004', 'Q5', 5 * 86400),                                                                                                  // organic, 5 days ago only
    ev({ kind: 'echo', waId: '77020000005', msg: { id: 'Q6', ts: nowS - 40, type: 'text', body: 'наше сообщение' } })                // only we wrote
  ] });
  const day = (o) => new Date(Date.now() + 5 * 3600e3 - o * 86400e3).toISOString().slice(0, 10);
  let r = await j(await admin('GET', '/api/inquiries?from=' + day(0) + '&to=' + day(0)));
  assert.deepEqual([r.total, r.target, r.organic, r.returning, r.old], [3, 1, 1, 1, 0]);
  r = await j(await admin('GET', '/api/inquiries?from=' + day(6) + '&to=' + day(0)));
  assert.deepEqual([r.total, r.target, r.organic, r.returning], [4, 1, 2, 1]);
  r = await j(await admin('GET', '/api/inquiries?from=' + day(29) + '&to=' + day(0)));
  assert.deepEqual([r.total, r.target, r.organic, r.returning], [4, 1, 3, 0]);
  assert.equal((await admin('GET', '/api/inquiries?from=bad')).status, 400);
});

test('«Разослать треки»: the track message goes through the QR-connected number into the client\'s chat (found or created), the order is marked; without QR -> no-connector', { skip }, async () => {
  const mkOrder = async (name, phone, track) => {
    const r = await admin('POST', '/api/orders', Object.assign({ name, phone, city: 'Алматы', productName: 'Отпариватель', qty: 1, sum: 12000 }, track ? { status: 'sent', delivery: 'Казпочта', track } : { status: 'paid' }));
    assert.equal(r.status, 201, await r.clone().text());
    return r.json();
  };
  const idOf = async (track) => (await db.prepare('SELECT id, num FROM orders WHERE track = ?').bind(track).first());
  // without a QR connection: the page must fall back to the manual way
  await db.prepare("UPDATE connector SET phone = '' WHERE id = 1").run();
  await mkOrder('Айгуль', '8 701 555 00 70', 'UU000000070KZ');
  let o = await idOf('UU000000070KZ');
  let r = await admin('POST', `/api/orders/${o.id}/send-track`, { text: 'Ваш трек UU000000070KZ' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, 'no-connector');
  // connected by QR
  await conn('POST', '/api/connector/state', { state: 'open', phone: '77011112233', name: 'Bikas', version: '1.0.0' });
  r = await admin('POST', `/api/orders/${o.id}/send-track`, { text: 'Ваш трек UU000000070KZ' });
  assert.equal(r.status, 200, await r.clone().text());
  const d = await r.json();
  assert.ok(d.trackSentAt);
  const c = await db.prepare("SELECT * FROM contacts WHERE ext_id = '77015550070'").first();   // a new chat for the order's phone (8 -> 7)
  assert.ok(c, 'chat created');
  assert.equal(c.order_id, o.id);
  assert.equal(c.traffic, 'old');                       // not counted as a new inquiry
  const ob = await db.prepare("SELECT * FROM outbox WHERE contact_id = ? AND type = 'text'").bind(c.id).first();
  assert.equal(ob.text, 'Ваш трек UU000000070KZ');
  assert.equal(ob.to_ext, '77015550070');
  assert.equal(ob.status, 'queued');
  assert.ok((await db.prepare('SELECT track_sent_at FROM orders WHERE id = ?').bind(o.id).first()).track_sent_at);
  // a client who wrote before under a hidden (@lid) number: the chat is found through the alias, no second chat
  await conn('POST', '/api/connector/events', { events: [ev({ waId: '26000000000071', lid: '26000000000071', msg: { id: 'LID71', ts: Math.floor(Date.now() / 1000) - 600, type: 'text', body: 'Здравствуйте' } })] });
  await db.prepare("INSERT INTO wa_alias (lid, phone, created_at) VALUES ('26000000000071', '77015550071', '2026-01-01') ON CONFLICT DO NOTHING").run().catch(async () => {
    await db.prepare("INSERT INTO wa_alias (lid, phone) VALUES ('26000000000071', '77015550071')").run();
  });
  await mkOrder('Динара', '+7 701 555 00 71', 'UU000000071KZ');
  o = await idOf('UU000000071KZ');
  r = await admin('POST', `/api/orders/${o.id}/send-track`, { text: 'Ваш трек UU000000071KZ' });
  assert.equal(r.status, 200, await r.clone().text());
  const n71 = await db.prepare("SELECT COUNT(*) AS n FROM contacts WHERE ext_id IN ('26000000000071', '77015550071')").first();
  assert.equal(n71.n, 1, 'one chat for the client');
  const ob71 = await db.prepare("SELECT o.to_ext FROM outbox o JOIN messages m ON m.id = o.message_id WHERE m.body = 'Ваш трек UU000000071KZ'").first();
  assert.ok(ob71, 'queued');
  // an order without a track or without a phone
  await mkOrder('Без трека', '+77015550072', '');
  o = await db.prepare("SELECT id FROM orders WHERE name = 'Без трека'").first();
  assert.equal((await admin('POST', `/api/orders/${o.id}/send-track`, { text: 'x' })).status, 400);
});
