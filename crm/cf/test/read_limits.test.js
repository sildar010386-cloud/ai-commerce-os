// The free D1 plan allows 5 million rows read a day (used up on 2026-12-26: nobody could sign in). Everything an open page
// repeats must stay cheap on a big base, and the cheap answers must equal the full ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let Miniflare = null;
try { ({ Miniflare } = require('miniflare')); } catch (e) { /* not installed */ }
const skip = Miniflare ? false : 'miniflare is not installed';
const O = 'http://crm.test', KEY = 'test-api-key-0123456789', PW = 'long-password-123', N = 3000;
const ENTRY = `
import worker from './worker.js';
let n = 0; const add = (r) => { n += (r && r.meta && r.meta.rows_read) || 0; return r; };
const w = (s) => ({ raw: s, bind: (...a) => w(s.bind(...a)), first: async () => add(await s.all()).results[0] || null, run: async () => add(await s.run()), all: async () => add(await s.all()) });
export default { async fetch(req, env, ctx) {
  if (new URL(req.url).pathname === '/__reads') { const x = n; n = 0; return Response.json(x); }
  const DB = { prepare: (q) => w(env.DB.prepare(q)), batch: async (l) => (await env.DB.batch(l.map((x) => x.raw))).map(add) };
  return worker.fetch(req, Object.assign({}, env, { DB }), ctx);
} };`;

test('polled requests stay cheap', { skip }, async (t) => {
  const src = path.join(__dirname, '../src'), dir = path.join(__dirname, '../migrations');
  const mf = new Miniflare({
    modules: [{ type: 'ESModule', path: 'entry.js', contents: ENTRY }].concat(fs.readdirSync(src).filter((f) => f.endsWith('.js'))
      .map((f) => ({ type: 'ESModule', path: f, contents: fs.readFileSync(path.join(src, f), 'utf8') }))),
    compatibilityDate: '2025-01-15', d1Databases: { DB: 'db' }, bindings: { CRM_API_KEY: KEY }
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  for (const f of fs.readdirSync(dir).sort()) {
    for (const st of fs.readFileSync(path.join(dir, f), 'utf8').replace(/--[^\n]*/g, '').split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await db.prepare(st).run();
  }
  const call = (m, p, b, h) => mf.dispatchFetch(O + p, { method: m, headers: Object.assign({ 'Content-Type': 'application/json', Origin: O }, h), body: b && JSON.stringify(b) });
  assert.equal((await call('POST', '/api/bootstrap', { email: 'a@b.kz', name: 'A', password: PW }, { 'X-Api-Key': KEY })).status, 201);
  const Cookie = (await call('POST', '/api/login', { email: 'a@b.kz', password: PW })).headers.get('set-cookie').split(';')[0];
  // one chat every 2 hours back from now; every 500th unread, every 10th from an ad
  await db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${N}) INSERT INTO contacts (channel, ext_id, phone, traffic, target_code, unread, first_message_at, last_message_at, last_inbound_at, created_at, updated_at) ` +
    "SELECT 'whatsapp', 'c' || i, '', CASE WHEN i % 10 = 0 THEN 'target' ELSE 'organic' END, 'A1', CASE WHEN i % 500 = 0 THEN 2 ELSE 0 END, " +
    "strftime('%Y-%m-%dT%H:%M:%S.000Z', 'now', '-' || (i * 2) || ' hours'), strftime('%Y-%m-%dT%H:%M:%S.000Z', 'now', '-' || (i * 2) || ' hours'), strftime('%Y-%m-%dT%H:%M:%S.000Z', 'now', '-' || (i * 2) || ' hours'), '', '' FROM n").run();
  const reads = async () => (await call('GET', '/__reads')).json();
  const get = async (p) => { await reads(); const r = await call('GET', p, undefined, { Cookie }); assert.equal(r.status, 200); return { d: await r.json(), n: await reads() }; };
  const one = async (sql, ...a) => (await db.prepare(sql).bind(...a).first()).n;

  await t.test('chat list', async () => {
    const full = await get('/api/chats?filter=all'), light = await get('/api/chats?filter=all&light=1'), count = await get('/api/chats?count=1');
    assert.equal(full.d.chats.length, 500); assert.equal(light.d.chats.length, 40); assert.equal(light.d.more, true);
    assert.deepEqual(light.d.chats, full.d.chats.slice(0, 40));
    assert.equal(full.d.unreadTotal, 12); assert.equal(light.d.unreadTotal, 12); assert.equal(count.d.unreadTotal, 12);
    assert.ok(light.n < 200 && count.n < 50 && full.n < N, [light.n, count.n, full.n].join());
  });
  await t.test('unread filter: right order, own index', async () => {
    const r = await get('/api/chats?filter=unread');
    assert.deepEqual(r.d.chats.map((c) => c.id), [500, 1000, 1500, 2000, 2500, 3000]); assert.ok(r.n < 100, String(r.n));
  });
  await t.test('Settings: counted only by the button', async () => {
    const no = await get('/api/wa-server'); assert.equal(no.d.diag, null); assert.ok(no.n < 50, String(no.n));
    const a = await get('/api/wa-server/diag'), b = await get('/api/wa-server');
    assert.equal(a.d.diag.contacts, N); assert.ok(a.d.diag.at); assert.deepEqual(b.d.diag, a.d.diag); assert.ok(b.n < 50, String(b.n));
    await db.prepare("UPDATE settings SET value = json_set(value, '$.at', 1) WHERE key = 'diag_cache'").run();
    await db.prepare('DELETE FROM contacts WHERE id = 7').run();
    const old = await get('/api/wa-server'); assert.equal(old.d.diag.contacts, N); assert.ok(old.n < 50, String(old.n));
    assert.equal((await get('/api/wa-server/diag')).d.diag.contacts, N - 1);
  });
  await t.test('periods: the same numbers as a full count, old chats are skipped', async () => {
    const day = (back) => new Date(Date.now() + 5 * 3600000 - back * 86400000).toISOString().slice(0, 10);
    for (const [from, to] of [[day(0), day(0)], [day(6), day(0)], [day(20), day(10)]]) {
      const q = `?from=${from}&to=${to}`, inq = await get('/api/inquiries' + q), ads = await get('/api/ads/leads' + q);
      assert.equal(inq.d.total, await one("SELECT COUNT(*) AS n FROM contacts WHERE date(last_inbound_at, '+5 hours') BETWEEN ? AND ?", from, to));
      assert.equal(ads.d.leads.reduce((s, x) => s + x.n, 0), await one("SELECT COUNT(*) AS n FROM contacts WHERE traffic = 'target' AND date(first_message_at, '+5 hours') BETWEEN ? AND ?", from, to));
      assert.ok(inq.n < 1000 && ads.n < 200, [inq.n, ads.n].join());
    }
  });
});

test('the background refresh merges into the list on the page', () => {
  const src = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
  const merge = vm.runInNewContext('(' + src.match(/function mergeChats\([\s\S]*?\n\}/)[0] + ')');
  const c = (id, lastAt) => ({ id, lastAt });
  const ids = (l) => Array.from(l, (x) => x.id);
  const list = [c(5, '5'), c(4, '4'), c(3, '3'), c(2, '2'), c(1, '1')];
  assert.deepEqual(ids(merge(list, [c(5, '5'), c(4, '4')])), [5, 4, 3, 2, 1]);          // nothing new
  assert.deepEqual(ids(merge(list, [c(2, '7'), c(6, '6')])), [2, 6, 5, 4, 3, 1]);       // an old chat moved up, a new one came
  assert.deepEqual(ids(merge(list, [c(5, '5'), c(3, '3')])), [5, 3, 2, 1]);             // chat 4 was merged away
});
