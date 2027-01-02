// Failed outgoing messages: the reason (outbox.error) is shown, and «Повторить отправку» re-queues them.
// Needs miniflare (npm i wrangler@3.114.17); skipped otherwise. Run: node --test test/retry.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '../src');
let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed (npm i wrangler@3.114.17)';

const ORIGIN = 'http://crm.test';
let mf, db, cookie, TOKEN, chatId, otherChatId;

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
  cookie = r.headers.get('set-cookie').split(';')[0];
  const admin = (m, p, b) => mf.dispatchFetch(ORIGIN + p, { method: m, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: b === undefined ? undefined : JSON.stringify(b) });
  TOKEN = (await (await admin('POST', '/api/wa-server/key', {})).json()).script.match(/CONNECTOR_TOKEN=(\S+)/)[1];
  await conn('POST', '/api/connector/state', { state: 'open', phone: '77011112233', name: 'Bikas' });
  const ev = (wa, id) => ({ kind: 'message', numberPhone: '77011112233', waId: wa, profileName: 'Клиент', msg: { id, ts: 1760000000, type: 'text', body: 'Здравствуйте' } });
  await conn('POST', '/api/connector/events', { events: [ev('77019998877', 'IN1'), ev('77015554433', 'IN2')] });
  const list = (await (await admin('GET', '/api/chats')).json()).chats;
  chatId = list.find((c) => c.phone === '77019998877').id;
  otherChatId = list.find((c) => c.phone === '77015554433').id;
});
after(async () => { if (mf) await mf.dispose(); });

const admin = (m, p, b) => mf.dispatchFetch(ORIGIN + p, { method: m, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie }, body: b === undefined ? undefined : JSON.stringify(b) });
const conn = (m, p, b) => mf.dispatchFetch(ORIGIN + p, { method: m, headers: Object.assign({ Authorization: 'Bearer ' + TOKEN }, b !== undefined ? { 'Content-Type': 'application/json' } : {}), body: b === undefined ? undefined : JSON.stringify(b) });
const thread = async (id) => (await (await admin('GET', '/api/chats/' + id)).json()).messages;

// Sends a text through the CRM and makes the connector fail it with `error`; returns the message id.
async function failedMessage(text, error, cid) {
  const r = await admin('POST', `/api/chats/${cid || chatId}/send`, { text });
  assert.equal(r.status, 200);
  const mid = (await r.json()).message.id;
  const q = await (await conn('GET', '/api/connector/outbox?ready=1')).json();
  const item = q.items.find((i) => i.text === text);
  assert.ok(item);
  await conn('POST', '/api/connector/ack', { id: item.id, ok: false, error });
  return mid;
}

test('failed outgoing message carries the translated reason; other messages have no error field', { skip }, async () => {
  const m1 = await failedMessage('один', 'empty text');
  const m2 = await failedMessage('два', 'Timed Out');
  const m3 = await failedMessage('три', 'Номер отключён');
  const m4 = await failedMessage('четыре', 'weird thing');
  const ok = (await (await admin('POST', `/api/chats/${chatId}/send`, { text: 'нормальное' })).json()).message;
  assert.ok(!('error' in ok), 'queued message has no error field');
  const msgs = await thread(chatId);
  const by = (id) => msgs.find((m) => m.id === id);
  assert.equal(by(m1).status, 'failed');
  assert.equal(by(m1).error, 'Пустое сообщение (empty text)');
  assert.equal(by(m2).error, 'WhatsApp не ответил вовремя (Timed Out)');
  assert.equal(by(m3).error, 'Номер отключён');
  assert.equal(by(m4).error, 'weird thing');
  assert.ok(!('error' in by(ok.id)));
  assert.ok(!msgs.filter((m) => m.direction === 'in').some((m) => 'error' in m));
});

test('"not connected" after all attempts shows the Russian text and the original; the latest outbox row wins', { skip }, async () => {
  const r = await admin('POST', `/api/chats/${chatId}/send`, { text: 'долгий' });
  const mid = (await r.json()).message.id;
  for (let i = 0; i < 20; i++) {
    await db.prepare("UPDATE outbox SET updated_at = ? WHERE status = 'queued'").bind(new Date(Date.now() - 31 * 1000).toISOString()).run();
    const q = await (await conn('GET', '/api/connector/outbox?ready=1')).json();
    const item = q.items.find((x) => x.text === 'долгий');
    assert.ok(item, 'attempt ' + (i + 1));
    await conn('POST', '/api/connector/ack', { id: item.id, ok: false, error: 'not connected' });
    if (i < 19) assert.equal((await thread(chatId)).find((x) => x.id === mid).status, 'queued', 'still queued after try ' + (i + 1));
  }
  const m = (await thread(chatId)).find((x) => x.id === mid);
  assert.equal(m.status, 'failed');
  assert.equal(m.error, 'Сервер WhatsApp был не подключён к WhatsApp (not connected)');
});

test('retry re-queues the message, adds a new outbox row and writes an audit line', { skip }, async () => {
  const mid = await failedMessage('повтор', 'empty text');
  const before = (await db.prepare('SELECT * FROM outbox WHERE message_id = ? ORDER BY id').bind(mid).all()).results;
  assert.equal(before.length, 1);
  const oldTs = (await db.prepare('SELECT ts FROM messages WHERE id = ?').bind(mid).first()).ts;
  await new Promise((r) => setTimeout(r, 5));
  const r = await admin('POST', `/api/chats/${chatId}/messages/${mid}/retry`, {});
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.ok, true);
  assert.equal(d.message.id, mid);
  assert.equal(d.message.status, 'queued');
  assert.ok(!('error' in d.message));
  assert.equal(typeof d.warning, 'string');
  const rows = (await db.prepare('SELECT * FROM outbox WHERE message_id = ? ORDER BY id').bind(mid).all()).results;
  assert.equal(rows.length, 2);
  const n = rows[1];
  assert.deepEqual([n.status, n.attempts, n.type, n.text, n.number_id, n.to_ext, n.contact_id], ['queued', 0, 'text', 'повтор', before[0].number_id, before[0].to_ext, before[0].contact_id]);
  assert.ok((await db.prepare('SELECT ts FROM messages WHERE id = ?').bind(mid).first()).ts > oldTs, 'ts moved to now');
  assert.equal((await thread(chatId)).find((m) => m.id === mid).status, 'queued');
  assert.ok((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE action = 'chat-retry'").first()).n >= 1);
  // the connector picks the new row up and sends it
  const q = await (await conn('GET', '/api/connector/outbox?ready=1')).json();
  const item = q.items.find((i) => i.id === n.id);
  assert.ok(item && item.text === 'повтор');
  await conn('POST', '/api/connector/ack', { id: item.id, ok: true, extMsgId: 'WA-RETRY-1' });
  assert.equal((await thread(chatId)).find((m) => m.id === mid).status, 'sent');
  // a second retry is refused: the message is not failed any more
  assert.equal((await admin('POST', `/api/chats/${chatId}/messages/${mid}/retry`, {})).status, 400);
});

test('retry refuses non-failed and incoming messages (400), a message of another chat (404), anonymous (401)', { skip }, async () => {
  const queued = (await (await admin('POST', `/api/chats/${chatId}/send`, { text: 'в очереди' })).json()).message.id;
  assert.equal((await admin('POST', `/api/chats/${chatId}/messages/${queued}/retry`, {})).status, 400);
  const incoming = (await thread(chatId)).find((m) => m.direction === 'in').id;
  assert.equal((await admin('POST', `/api/chats/${chatId}/messages/${incoming}/retry`, {})).status, 400);
  const failed = await failedMessage('чужой', 'empty text');
  assert.equal((await admin('POST', `/api/chats/${otherChatId}/messages/${failed}/retry`, {})).status, 404, 'wrong chat');
  assert.equal((await admin('POST', `/api/chats/${chatId}/messages/999999/retry`, {})).status, 404);
  assert.equal((await admin('POST', '/api/chats/999999/messages/1/retry', {})).status, 404);
  assert.equal((await mf.dispatchFetch(ORIGIN + `/api/chats/${chatId}/messages/${failed}/retry`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await thread(chatId)).find((m) => m.id === failed).status, 'failed', 'untouched');
});

test('retry after a bad-request failure sends to the known hidden number (lid)', { skip }, async () => {
  const phone = '77015554433';
  const mid = await failedMessage('на скрытый', 'bad-request', otherChatId);   // no alias yet: failed, nothing else to try
  assert.equal((await thread(otherChatId)).find((m) => m.id === mid).error, 'WhatsApp отклонил отправку на этот номер (bad-request; скрытый номер клиента неизвестен)');
  assert.equal((await conn('POST', '/api/connector/events', { events: [{ kind: 'alias', numberPhone: '77011112233', lid: '66600011122233', phone }] })).status, 200);
  const r = await admin('POST', `/api/chats/${otherChatId}/messages/${mid}/retry`, {});
  assert.equal(r.status, 200);
  const rows = (await db.prepare('SELECT * FROM outbox WHERE message_id = ? ORDER BY id').bind(mid).all()).results;
  assert.equal(rows.length, 2);
  assert.equal(rows[1].to_ext, '66600011122233');
  const q = await (await conn('GET', '/api/connector/outbox?ready=1')).json();
  const item = q.items.find((i) => i.id === rows[1].id);
  assert.ok(item);
  assert.deepEqual([item.to, item.lid, item.lidAlt], ['66600011122233', true, undefined]);
  await conn('POST', '/api/connector/ack', { id: item.id, ok: true, extMsgId: 'WA-LID-1' });
  assert.equal((await thread(otherChatId)).find((m) => m.id === mid).status, 'sent');
});
