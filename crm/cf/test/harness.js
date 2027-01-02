// Shared setup of the client-base and agent tests: the Worker on miniflare with a local D1, a stubbed Workers AI, a settable
// clock and a counter of rows written. Production code only sees the usual bindings.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed (npm i wrangler@3.114.17)';

const SRC = path.join(__dirname, '../src');
const ORIGIN = 'http://crm.test';
const KEY = 'test-api-key-0123456789';
const PHONE = '77011110000';

// The wrapper moves the clock of the whole Worker (Date) by an offset, so nothing in src/ needs a test hook.
const WRAPPER = `
import worker from './worker.js';
const RealDate = Date;
let offset = 0;
globalThis.Date = class extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); }
  static now() { return RealDate.now() + offset; }
};
const T = { now: 0, replies: [], calls: [], error: '', written: 0, voice: null, options: null };
const AI = { async run(model, req, options) {
  if (/whisper/.test(model)) { T.heard = (T.heard || 0) + 1; return T.voice || { text: '' }; }
  T.calls.push({ model, req }); T.options = options;
  if (T.error) throw new Error(T.error);
  const r = T.replies.length > 1 ? T.replies.shift() : T.replies[0];
  const text = r === undefined ? '{"reply":"Здравствуйте! Что вас интересует?","action":"none"}' : r;
  return model.startsWith('anthropic/') ? { type: 'message', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }] } : { response: text };
} };
const note = (r) => { T.written += (r && r.meta && r.meta.rows_written) || 0; return r; };
function statement(s) {
  return { raw: s, bind: (...a) => statement(s.bind(...a)), first: (...a) => s.first(...a),
    run: async () => note(await s.run()), all: async () => note(await s.all()) };
}
const counted = (db) => ({ prepare: (sql) => statement(db.prepare(sql)), batch: async (list) => (await db.batch(list.map((x) => x.raw))).map(note) });
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/__test') {
      if (req.method === 'POST') { const b = await req.json(); Object.assign(T, b); if (b.now) offset = b.now - RealDate.now(); }
      return Response.json(T);
    }
    const e = Object.assign({}, env, { AI, DB: counted(env.DB) });
    const waits = [];
    if (url.pathname === '/__cron') {
      await worker.scheduled({ cron: '*/5 1-18 * * *', scheduledTime: Date.now() }, e, { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
      return Response.json({ ok: true });
    }
    const res = await worker.fetch(req, e, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return res;
  }
};`;

// Today at the given hour of Almaty (UTC+5), in ms.
const almaty = (hour, minute = 0) => Math.floor((Date.now() + 5 * 3600000) / 86400000) * 86400000 - 5 * 3600000 + hour * 3600000 + minute * 60000;

async function start(extra = {}) {
  const names = ['worker.js', 'wa.js', 'source.js', 'extract.js', 'fx.js', 'connector_script.js', 'connector_windows.js', 'clients.js', 'agent.js', 'agent_media.js', 'agent_follow.js', 'agent_texts.js', 'homes.js', 'notify.js', 'report.js'];
  const mf = new Miniflare({
    ...extra,
    modules: [{ type: 'ESModule', path: 'entry.js', contents: WRAPPER }].concat(names.map((f) => ({ type: 'ESModule', path: f, contents: fs.readFileSync(path.join(SRC, f), 'utf8') }))),
    compatibilityDate: '2025-01-15', d1Databases: { DB: 'db' }, bindings: { CRM_API_KEY: KEY }
  });
  const db = await mf.getD1Database('DB');
  const dir = path.join(__dirname, '../migrations');
  for (const f of fs.readdirSync(dir).sort()) {
    const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '');
    for (const st of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(st).run();
  }
  const call = async (method, p, body, headers) => {
    const r = await mf.dispatchFetch(ORIGIN + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => null), headers: r.headers };
  };
  const hook = (p, body) => call('POST', p, body, { 'X-Api-Key': KEY });
  assert.equal((await hook('/api/bootstrap', { email: 'a@b.kz', name: 'Админ', password: 'long-password-123' })).status, 201);
  const session = async (email) => {
    const r = await call('POST', '/api/login', { email, password: 'long-password-123' }, { Origin: ORIGIN });
    assert.equal(r.status, 200);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return (method, p, body) => call(method, p, body, { Origin: ORIGIN, Cookie: cookie });
  };
  const admin = await session('a@b.kz');
  assert.equal((await admin('POST', '/api/users', { email: 'm@b.kz', name: 'Менеджер', password: 'long-password-123' })).status, 201);
  const manager = await session('m@b.kz');
  const key = await admin('POST', '/api/wa-server/key', {});
  const token = key.data.script.match(/CONNECTOR_TOKEN=(\S+)/)[1];
  const conn = (method, p, body) => call(method, p, body, { Authorization: 'Bearer ' + token });

  const T = async (patch) => (await call(patch ? 'POST' : 'GET', '/__test', patch)).data;
  let clock = almaty(12);
  await T({ now: clock });
  // moving the clock keeps the connector «online»
  const at = async (ms) => { clock = ms; await T({ now: ms }); await online(); };
  const online = () => conn('POST', '/api/connector/state', { state: 'open', phone: PHONE, name: 'Bikas', version: '1' });
  await online();
  let seq = 0;
  // a message of a client (or an echo of ours) at the time of the test clock
  const event = async (from, text, extra = {}, msg = {}) => {
    const id = msg.id || 'M' + (++seq);
    const r = await conn('POST', '/api/connector/events', { events: [Object.assign({ kind: 'message', numberPhone: PHONE, waId: from, profileName: 'Клиент', msg: Object.assign({ id, ts: Math.floor(clock / 1000) + Math.min(seq, 1), type: 'text', body: text }, msg) }, extra)] });
    assert.equal(r.status, 200);
    return id;
  };
  const cron = () => call('POST', '/__cron', {});
  const poll = async () => (await conn('GET', '/api/connector/outbox?ready=1')).data.items;
  const ack = (id, ok = true, error) => conn('POST', '/api/connector/ack', { id, ok, extMsgId: ok ? 'X' + id : '', error });
  const q = async (sql, ...b) => (await db.prepare(sql).bind(...b).all()).results;
  const one = async (sql, ...b) => (await q(sql, ...b))[0];
  return { mf, db, admin, manager, conn, hook, T, at, now: () => clock, online, event, cron, poll, ack, q, one };
}
const phone = (n) => '7701' + String(1110000 + n).padStart(7, '0');

module.exports = { start, skip, almaty, phone, PHONE, ORIGIN };
