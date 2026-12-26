// The real Baileys socket (a copy of the installed package) gets two offline items: one that fails and an ordinary client message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { patchBaileys, PATCHES } from '../src/baileys-patch.js';

const modules = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules');

function copyPackage(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bikas-baileys-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.symlinkSync(modules, path.join(root, 'node_modules'), 'junction');
  const dir = path.join(root, 'baileys');
  fs.cpSync(path.join(modules, '@whiskeysockets', 'baileys'), dir, { recursive: true });
  for (const p of PATCHES) {                                    // the installed copy may be patched already
    const f = path.join(dir, 'lib', 'Socket', p.file);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(p.to, () => p.from));
  }
  return dir;
}

async function connect(t, dir) {
  const B = await import(pathToFileURL(path.join(dir, 'lib', 'index.js')).href);
  const { WebSocketServer } = await import(pathToFileURL(path.join(modules, 'ws', 'wrapper.mjs')).href);
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => server.on('listening', r));
  const errors = [];
  const logger = { level: 'error', child: () => logger, trace() {}, debug() {}, info() {}, warn() {}, error: (o, m) => errors.push(m) };
  const store = {};
  const keys = {
    get: async (type, ids) => Object.fromEntries(ids.map((id) => [id, (store[type] || {})[id]]).filter((x) => x[1])),
    set: async (data) => { for (const k in data) store[k] = Object.assign(store[k] || {}, data[k]); }
  };
  const creds = Object.assign(B.initAuthCreds(), { me: { id: '77010000001:5@s.whatsapp.net', name: 'x' } });
  const sock = B.default({
    auth: { creds, keys }, logger, version: [2, 3000, 1], waWebSocketUrl: `ws://127.0.0.1:${server.address().port}`,
    defaultQueryTimeoutMs: 300, connectTimeoutMs: 12000, shouldSyncHistoryMessage: () => false
  });
  t.after(() => { try { sock.end(undefined); } catch (e) { /* ignore */ } for (const c of server.clients) c.terminate(); server.close(); });
  for (let i = 0; i < 100 && !sock.ws.isOpen; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(sock.ws.isOpen, true);
  return { B, sock, errors, server };
}

async function run(t, dir) {
  const { B, sock, errors } = await connect(t, dir);
  const got = [];
  sock.ev.on('messages.upsert', (u) => got.push(...u.messages.map((m) => ({ type: u.type, id: m.key.id, text: m.message && m.message.conversation, stub: m.messageStubType }))));
  const text = B.proto.Message.encode({ conversation: 'проверка' }).finish();
  const at = String(Math.floor(Date.now() / 1000));
  const node = (id, content) => ({ tag: 'message', attrs: { id, from: '77020000002@s.whatsapp.net', type: 'text', t: at, offline: '1' }, content });
  // «unavailable»: Baileys asks our phone to resend it; the request fails (WhatsApp said bad-request, here it times out)
  sock.ws.emit('CB:message', node('BAD', [{ tag: 'unavailable', attrs: {} }]));
  sock.ws.emit('CB:message', node('GOOD', [{ tag: 'plaintext', attrs: {}, content: text }]));
  for (let i = 0; i < 70 && !got.some((m) => m.id === 'GOOD'); i++) { await new Promise((r) => setTimeout(r, 100)); sock.ev.flush(); }
  // one more after the failure: a loop that died never takes it
  sock.ws.emit('CB:message', node('LATER', [{ tag: 'plaintext', attrs: {}, content: text }]));
  await new Promise((r) => setTimeout(r, 300)); sock.ev.flush();
  return { got, errors };
}

test('one failed offline item stops everything behind it in the original Baileys', { timeout: 40000, concurrency: true }, async (t) => {
  const { got, errors } = await run(t, copyPackage(t));
  assert.ok(errors.some((m) => /processing offline nodes/.test(m)));      // the line of the field log
  assert.deepEqual(got, []);
});

test('with the fix the messages behind a failed offline item arrive, and the failed one leaves a placeholder', { timeout: 40000, concurrency: true }, async (t) => {
  const dir = copyPackage(t);
  assert.equal(patchBaileys(dir), true);
  const { got, errors } = await run(t, dir);
  assert.ok(!errors.some((m) => /processing offline nodes/.test(m)));
  assert.deepEqual(got.map((m) => m.id), ['BAD', 'GOOD', 'LATER']);
  assert.equal(got[1].text, 'проверка');
  assert.ok(got[0].stub);
});

// WhatsApp's side: 250 kept items, 100 per offline_batch request, a live message only after the last batch.
async function batches(t, dir) {
  const { sock, server } = await connect(t, dir);
  await new Promise((r) => setTimeout(r, 200));
  for (const l of sock.ws.listeners('frame')) if (/native code/.test(String(l))) sock.ws.off('frame', l);   // the handshake still waits: our frames are not its answer
  let left = 250, ended = false, requests = 0, ask = null;
  const node = (o) => { sock.ws.emit('frame', o); };
  const serve = () => {
    requests++;
    setTimeout(() => {
      const n = Math.min(100, left);
      left -= n;
      for (let i = 0; i < n; i++) node({ tag: 'receipt', attrs: { id: 'R' + left + '-' + i, offline: '1' } });
      if (!left && !ended) { ended = true; sock.ws.emit('CB:ib,,offline', { tag: 'ib', attrs: {}, content: [{ tag: 'offline', attrs: { count: '250' } }] }); }
    }, 20);
  };
  // before the noise handshake the frames are plain bytes: every request is the same as the first one
  for (const c of server.clients) c.on('message', (buf) => { const h = buf.toString('hex'); if (ask === null) ask = h; if (h === ask) serve(); });
  sock.ws.emit('CB:ib,,offline_preview', { tag: 'ib', attrs: {}, content: [{ tag: 'offline_preview', attrs: { count: '250' } }] });
  await new Promise((r) => setTimeout(r, 1500));
  return { left, ended, requests };
}

test('the original Baileys asks for one batch of 100 and never gets the rest', { timeout: 40000 }, async (t) => {
  assert.deepEqual(await batches(t, copyPackage(t)), { left: 150, ended: false, requests: 1 });
});

test('with the fix every batch is requested, and nothing more after the last', { timeout: 40000 }, async (t) => {
  const dir = copyPackage(t);
  assert.equal(patchBaileys(dir), true);
  assert.deepEqual(await batches(t, dir), { left: 0, ended: true, requests: 3 });
});

test('the fix is idempotent and reports an unknown Baileys instead of breaking it', (t) => {
  const dir = copyPackage(t), f = path.join(dir, 'lib', 'Socket', 'messages-recv.js');
  assert.equal(patchBaileys(dir), true);
  const once = fs.readFileSync(f, 'utf8');
  assert.equal(patchBaileys(dir), true);
  assert.equal(fs.readFileSync(f, 'utf8'), once);
  fs.writeFileSync(f, 'export const x = 1;\n');
  const warned = [];
  assert.equal(patchBaileys(dir, { warn: (m) => warned.push(m) }), false);
  assert.equal(warned.length, 1);
  assert.equal(fs.readFileSync(f, 'utf8'), 'export const x = 1;\n');
  assert.equal(patchBaileys(path.join(dir, 'nowhere')), false);
});
