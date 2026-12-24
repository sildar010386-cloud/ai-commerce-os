// Two installs on one computer (first and second phone): own folders, settings, ports; neither touches the other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config.js';
import { pickOrphans } from '../src/procs.js';
import { slotOfHome, regenerateHelpers, ensureDesktopShortcut } from '../src/update.js';

const connectorDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = fs.readFileSync(path.join(connectorDir, 'windows', 'setup.template.cmd'), 'utf8').replace(/\r\n/g, '\n');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bikas-two-'));
const none = () => { throw new Error('no file'); };
const H1 = 'C:\\Users\\Owner\\AppData\\Local\\BikasWhatsApp', H2 = H1 + '2';

test('slot of an install folder', () => {
  assert.deepEqual([H1, H2, H2 + '\\', 'c:\\x\\bikaswhatsapp2', '/tmp/a/BikasWhatsApp2', '/h', ''].map(slotOfHome), [1, 2, 2, 2, 2, 1, 1]);
});

test('config: phone 1 is exactly as before, phone 2 has its own folder, files and ports', () => {
  const o = { platform: 'win32', readFile: none, homedir: 'C:\\Users\\Owner' };
  const a = loadConfig({ LOCALAPPDATA: 'C:\\Users\\Owner\\AppData\\Local' }, o);   // no new settings at all
  assert.deepEqual([a.home, a.lockPort, a.instancePort], [H1, 47653, 47654]);
  const b = loadConfig({ BIKAS_HOME: H2 }, o);
  assert.deepEqual([b.lockPort, b.instancePort], [47663, 47664]);
  for (const k of ['envFile', 'stateDir', 'authDir', 'queueFile', 'logFile', 'appDir']) {
    assert.notEqual(a[k], b[k], k);
    assert.ok(a[k].startsWith(H1 + '\\'), k);
    assert.ok(b[k].startsWith(H2 + '\\'), k);
  }
  const c = loadConfig({ BIKAS_HOME: H2 }, { platform: 'win32', readFile: () => 'BIKAS_LOCK_PORT=5001\r\nBIKAS_INSTANCE_PORT=5002\r\n' });
  assert.deepEqual([c.lockPort, c.instancePort], [5001, 5002]);
});

test('leftover processes: each install only finds its own, although one folder name starts with the other', () => {
  const proc = (pid, home) => ({ pid, name: 'node.exe', exe: home + '\\node\\node.exe', cmd: '"' + home + '\\node\\node.exe" "' + home + '\\app\\src\\index.js"' });
  const noExe = (pid, home) => Object.assign(proc(pid, home), { exe: '' });
  const list = [proc(1, H1), proc(2, H2), noExe(3, H1), noExe(4, H2)];
  assert.deepEqual(pickOrphans(list, { home: H1, selfPid: 99, platform: 'win32' }).map((p) => p.pid), [1, 3]);
  assert.deepEqual(pickOrphans(list, { home: H2, selfPid: 99, platform: 'win32' }).map((p) => p.pid), [2, 4]);
});

test('installer template: command lines are always matched with the folder plus a backslash', () => {
  assert.ok(!/IndexOf\(\$Root,/.test(TEMPLATE), 'BikasWhatsApp is a prefix of BikasWhatsApp2');
  assert.equal((TEMPLATE.match(/^\$Slot = 1$/gm) || []).length, 1);
  // tools.ps1 inside the template stays valid for phone 1 as written: the program installed today copies it word for word
  const tools = /\$ToolsPs1 = @'\n([\s\S]*?)\n'@/.exec(TEMPLATE)[1];
  assert.ok(tools.split('\n').includes("$Name = 'BikasWhatsApp'"));
  assert.ok(!tools.includes('$Slot'));
});

test('helper scripts and shortcut of phone 2 point at phone 2 only; phone 1 stays on phone 1', () => {
  const root = tmp();
  const made = (name) => {
    const home = path.join(root, name);
    fs.mkdirSync(path.join(home, 'app', 'windows'), { recursive: true });
    fs.writeFileSync(path.join(home, 'app', 'windows', 'setup.template.cmd'), TEMPLATE);
    fs.writeFileSync(path.join(home, 'tools.ps1'), 'old');
    regenerateHelpers(home);
    return { home, tools: fs.readFileSync(path.join(home, 'tools.ps1'), 'utf8'), stop: fs.readFileSync(path.join(home, 'Остановить.cmd'), 'latin1') };
  };
  const a = made('BikasWhatsApp'), b = made('BikasWhatsApp2');
  assert.match(a.tools, /\r\n\$Name = 'BikasWhatsApp'\r\n/);
  assert.match(a.stop, /bikas-tools\.ps1" stop/);
  assert.match(b.tools, /\r\n\$Name = 'BikasWhatsApp2'\r\n/);
  assert.ok(!b.tools.includes("$Name = 'BikasWhatsApp'"));
  assert.match(b.stop, /bikas-tools2\.ps1" stop/);
  const scripts = [];
  const run = (cmd, args) => { scripts.push(args.at(-1)); return { status: 0 }; };
  ensureDesktopShortcut(a.home, { platform: 'win32', run });
  ensureDesktopShortcut(b.home, { platform: 'win32', run });
  assert.ok(scripts[0].includes("'Bikas WhatsApp.lnk'"));
  assert.ok(scripts[1].includes("'Bikas WhatsApp 2.lnk'"));
});

test('two supervisors run at once with their own homes and ports; starting one does not kill the other', { skip: process.platform === 'win32' }, async (t) => {
  const root = tmp(), base = 20000 + Math.floor(Math.random() * 20000);
  const src = (f) => pathToFileURL(path.join(connectorDir, 'src', f)).href;
  // a stand-in for the connector: real config and real instance lock, no WhatsApp
  const stub = `
    import fs from 'node:fs';
    import { loadConfig } from '${src('config.js')}';
    import { acquireInstance } from '${src('instance.js')}';
    const cfg = loadConfig(process.env);
    const lock = await acquireInstance({ port: cfg.instancePort, dir: cfg.stateDir });
    if (!lock.ok) process.exit(98);
    fs.writeFileSync(cfg.home + '/running', process.pid + ' ' + cfg.token);
    process.on('message', (m) => { if (m && m.cmd === 'stop') process.exit(0); });
    setInterval(() => {}, 1000);
  `;
  const setup = (name, ports, token) => {
    const home = path.join(root, name);
    fs.mkdirSync(path.join(home, 'app', 'src'), { recursive: true });
    fs.writeFileSync(path.join(home, 'app', 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(home, 'app', 'src', 'index.js'), stub);
    fs.writeFileSync(path.join(home, 'config.env'), `CRM_URL=http://127.0.0.1:1\nCONNECTOR_TOKEN=${token}\nBIKAS_LOCK_PORT=${ports}\nBIKAS_INSTANCE_PORT=${ports + 1}\n`);
    return home;
  };
  const h1 = setup('BikasWhatsApp', base, 'key-one'), h2 = setup('BikasWhatsApp2', base + 2, 'key-two');
  const procs = [];
  const start = (home) => {
    const p = spawn(process.execPath, [path.join(connectorDir, 'src', 'supervisor.js')], { env: { PATH: process.env.PATH, BIKAS_HOME: home }, stdio: 'ignore' });
    p.done = new Promise((r) => p.on('exit', r));
    procs.push(p);
    return p;
  };
  t.after(async () => { for (const p of procs) { p.kill('SIGTERM'); await p.done; } });
  const waitFor = async (f) => { for (let i = 0; i < 200 && !fs.existsSync(f); i++) await new Promise((r) => setTimeout(r, 50)); return fs.readFileSync(f, 'utf8'); };
  const second = start(h2);
  const [pid2] = (await waitFor(path.join(h2, 'running'))).split(' ');
  const first = start(h1);   // its cleanup of leftovers runs now, while phone 2 is working
  const [pid1, token1] = (await waitFor(path.join(h1, 'running'))).split(' ');
  assert.equal(token1, 'key-one');
  assert.equal(fs.readFileSync(path.join(h2, 'running'), 'utf8'), `${pid2} key-two`);
  assert.notEqual(pid1, pid2);
  process.kill(Number(pid1), 0); process.kill(Number(pid2), 0);   // both alive
  assert.equal(first.exitCode, null); assert.equal(second.exitCode, null);
  assert.ok(!/killing a leftover/.test(fs.readFileSync(path.join(h1, 'connector.log'), 'utf8')));
  // a second copy of the same install is refused
  assert.equal(await start(h2).done, 99);
});
