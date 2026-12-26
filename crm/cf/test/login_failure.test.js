// Sign-in when the database fails (owner 2026-12-26): short failures are repeated, cleanup never blocks the sign-in,
// a lasting failure names its reason and never shows the raw database text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed';
const O = 'http://crm.test', KEY = 'test-api-key-0123456789', PW = 'long-password-123';
const ENTRY = `
import worker from './worker.js';
let F = null;   // { match, message, times }
const hit = (sql) => { if (F && F.times > 0 && sql.includes(F.match)) { F.times--; throw new Error(F.message); } };
const wrap = (s, sql) => ({ raw: s, sql, bind: (...a) => wrap(s.bind(...a), sql), first: async (...a) => { hit(sql); return s.first(...a); },
  run: async () => { hit(sql); return s.run(); }, all: async () => { hit(sql); return s.all(); } });
export default { async fetch(req, env, ctx) {
  if (new URL(req.url).pathname === '/__fail') { F = await req.json(); return new Response('ok'); }
  const DB = { prepare: (q) => wrap(env.DB.prepare(q), q), batch: async (l) => { l.forEach((x) => hit(x.sql)); return env.DB.batch(l.map((x) => x.raw)); } };
  return worker.fetch(req, Object.assign({}, env, { DB }), ctx);
} };`;

test('sign-in and database failures', { skip }, async (t) => {
  const src = path.join(__dirname, '../src');
  const mf = new Miniflare({
    modules: [{ type: 'ESModule', path: 'entry.js', contents: ENTRY }].concat(fs.readdirSync(src).filter((f) => f.endsWith('.js'))
      .map((f) => ({ type: 'ESModule', path: f, contents: fs.readFileSync(path.join(src, f), 'utf8') }))),
    compatibilityDate: '2025-01-15', d1Databases: { DB: 'db' }, bindings: { CRM_API_KEY: KEY }
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB'), dir = path.join(__dirname, '../migrations');
  for (const f of fs.readdirSync(dir).sort()) {
    for (const st of fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '').split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(st).run();
  }
  const call = async (m, p, b, h) => {
    const r = await mf.dispatchFetch(O + p, { method: m, headers: Object.assign({ 'Content-Type': 'application/json', Origin: O }, h), body: b && JSON.stringify(b) });
    return { s: r.status, d: await r.json().catch(() => null), c: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const broken = (match, message, times) => call('POST', '/__fail', { match, message, times });
  const login = (password = PW) => call('POST', '/api/login', { email: 'a@b.kz', password });
  assert.equal((await call('POST', '/api/bootstrap', { email: 'a@b.kz', name: 'A', password: PW }, { 'X-Api-Key': KEY })).s, 201);

  await t.test('normal sign-in', async () => {
    const r = await login(); assert.equal(r.s, 200);
    assert.equal((await call('GET', '/api/me', undefined, { Cookie: r.c })).d.user.email, 'a@b.kz');
  });
  await t.test('a short failure is repeated', async () => {
    await broken('INTO sessions', 'D1_ERROR: D1 DB is overloaded. Requests queued for too long.', 2);
    const r = await login(); assert.equal(r.s, 200);
    await broken('FROM sessions s', 'D1_ERROR: Network connection lost.', 2);
    assert.equal((await call('GET', '/api/me', undefined, { Cookie: r.c })).d.user.email, 'a@b.kz');
  });
  await t.test('failed cleanup does not block', async () => {
    await broken('DELETE FROM sessions WHERE expires_at', 'D1_ERROR: anything', 99);
    assert.equal((await login()).s, 200);
  });
  await t.test('a lasting failure names the reason, not the raw text', async () => {
    await broken('INTO sessions', 'D1_ERROR: Exceeded maximum DB size SECRETTEXT', 99);
    let r = await login(); assert.equal(r.s, 500); assert.match(r.d.error, /Пароль верный.*Д1/); assert.doesNotMatch(r.d.error, /SECRETTEXT/); assert.equal(r.c, '');
    await broken('FROM users WHERE email', 'boom SECRETTEXT', 99);
    r = await login(); assert.equal(r.s, 500); assert.match(r.d.error, /П1/); assert.doesNotMatch(r.d.error, /SECRETTEXT/);
  });
  await t.test('a wrong password stays 401 without a session', async () => {
    await broken('nothing', '', 0);
    const r = await login('wrong-password-1'); assert.equal(r.s, 401); assert.equal(r.c, '');
  });
});
