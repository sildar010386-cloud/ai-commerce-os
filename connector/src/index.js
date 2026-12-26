// Entry point: wires Baileys, the CRM client and the bridge together. Config comes from the environment (systemd
// EnvironmentFile=/etc/bikas-connector.env on Linux, config.env in the install folder on Windows): CRM_URL, CONNECTOR_TOKEN,
// optional STATE_DIR / AUTH_DIR / QUEUE_FILE / LOG_FILE / ENV_FILE / BIKAS_HOME (see config.js).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import QRCode from 'qrcode';
import { useDurableAuthState } from './authstate.js';
import { createCrm } from './crm.js';
import { createEventQueue } from './queue.js';
import { createBridge } from './bridge.js';
import { prepareVoice } from './media.js';
import { loadConfig } from './config.js';
import { installedVersion } from './update.js';
import { makeBaileysLogger, short } from './safelog.js';
import { acquireInstance, EXIT_ANOTHER_RUNNING } from './instance.js';
import { patchBaileys } from './baileys-patch.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
// The version shown in the CRM (Настройки → Подключение WhatsApp): package version + the installed commit, e.g. 1.0.0+7e0d228,
// so a screenshot tells which update is on the computer.
const cfg0 = loadConfig(process.env);
const commit = cfg0.home ? installedVersion(cfg0.home).slice(0, 7) : '';
const VERSION = pkg.version + (commit ? '+' + commit : '');

const cfg = loadConfig(process.env);
const CRM_URL = cfg.crmUrl, TOKEN = cfg.token, STATE_DIR = cfg.stateDir, AUTH_DIR = cfg.authDir;
if (!/^https?:\/\//.test(CRM_URL) || !TOKEN) {
  console.error(`CRM_URL and CONNECTOR_TOKEN must be set (environment or ${cfg.envFile})`);
  process.exit(2);
}

// Plain one-line messages on stdout: the supervisor prefixes the time and writes them to connector.log.
const line = (tag) => (m) => console.log(tag + short(m, 400));
const onBaileysError = { fn: null };                           // set to the bridge below (messages Baileys drops undecrypted)
const onBaileysInfo = { fn: null };                            // set to the bridge below (which step of a connect Baileys is in)
// Baileys: compact warn/error lines, no payloads. Info goes to the bridge, which logs only the few connect steps it needs.
const logger = makeBaileysLogger(line(''), 'warn', (o, m) => onBaileysError.fn && onBaileysError.fn(o, m), (o, m) => onBaileysInfo.fn && onBaileysInfo.fn(o, m));
const appLog = { info: line(''), warn: line('WARN '), error: line('ERROR ') };

// Only one connector per computer: two processes on one WhatsApp session replace each other. Taken BEFORE the auth folder is touched.
fs.mkdirSync(STATE_DIR, { recursive: true });
const instanceLock = await acquireInstance({ port: cfg.instancePort, dir: STATE_DIR, log: (m) => console.log(m) });
if (!instanceLock.ok) process.exit(EXIT_ANOTHER_RUNNING);
fs.mkdirSync(AUTH_DIR, { recursive: true });

// Loaded only now: the two fixes must be in the file before Node reads it (see baileys-patch.js).
patchBaileys(path.join(here, '..', 'node_modules', '@whiskeysockets', 'baileys'), appLog);
const { default: makeWASocket, fetchLatestBaileysVersion, downloadMediaMessage, downloadHistory, processHistoryMessage, Browsers, BufferJSON, initAuthCreds, proto } = await import('@whiskeysockets/baileys');

const INSTANCE_ID = crypto.randomBytes(6).toString('hex');   // new on every start; sent to the CRM in every call
appLog.info(`connector ${VERSION} started: pid ${process.pid}, instance ${INSTANCE_ID}`);
// Windows does not kill a child with its parent: leave when the supervisor that started us is gone.
const parentPid = Number(process.env.BIKAS_PARENT_PID) || 0;
if (parentPid) {
  setInterval(() => {
    let alive = true;
    try { process.kill(parentPid, 0); } catch (e) { alive = e && e.code === 'EPERM'; }
    if (!alive) { appLog.info('the supervisor is gone: exiting'); process.exit(0); }
  }, 5000).unref();
}
const crm = createCrm({ url: CRM_URL, token: TOKEN, instanceId: INSTANCE_ID, log: logger });
const queue = createEventQueue({ file: cfg.queueFile, send: (events) => crm.events(events), log: appLog });

const FULL_SYNC = process.env.SYNC_FULL_HISTORY === '1';
const voiceHint = { current: null };
const bridgeRef = { current: null };
let waVersion;
let auth = null;    // the session store of the current socket (flushed before a planned stop)
async function makeSocket({ full = false } = {}) {
  const deep = full || FULL_SYNC;
  auth = await useDurableAuthState(AUTH_DIR, { BufferJSON, initAuthCreds, proto });
  const { state, saveCreds } = auth;
  if (!waVersion) {
    try { waVersion = (await fetchLatestBaileysVersion()).version; } catch (e) { waVersion = undefined; }
  }
  const sock = makeWASocket({
    auth: state,
    version: waVersion,
    logger,
    // Field report 2026-11-04: Browsers.windows('Desktop') + syncFullHistory makes Baileys announce webSubPlatform WIN32
    // (validate-connection.js getWebInfo) and WhatsApp closes every connection at once (code 428 "Connection Terminated"),
    // even with a fresh session, so no QR is ever shown. The first install (windows/Chrome, no full sync) paired fine.
    // Default = that proven WhatsApp Web identity; the phone still sends the initial + recent history on pairing, and
    // shouldSyncHistoryMessage: () => true makes Baileys keep it (its default drops it when syncFullHistory is off).
    // full (CRM button «Загрузить полную историю», see fullSync in bridge.js) or SYNC_FULL_HISTORY=1: the macOS desktop identity
    // (webSubPlatform DARWIN) that Baileys documents for the full history; the bridge returns to the default when WhatsApp refuses it.
    browser: deep ? Browsers.macOS('Desktop') : Browsers.windows('Chrome'),
    markOnlineOnConnect: false,          // keep push notifications on the owner's phone
    syncFullHistory: deep,
    shouldSyncHistoryMessage: () => true,
    patchMessageBeforeSending: (msg) => {
      // Voice-note waveform (see bridge.js voiceHint): Baileys overwrites it with undefined when it cannot decode the audio.
      const hint = voiceHint.current;
      if (hint && msg && msg.audioMessage && msg.audioMessage.ptt) {
        return Object.assign({}, msg, { audioMessage: Object.assign({}, msg.audioMessage, { waveform: hint.waveform, seconds: hint.seconds }) });
      }
      return msg;
    },
    generateHighQualityLinkPreview: false,
    // Field report 2026-11-10: Baileys downloads the history and app-state blobs with axios and no timeout, inside the queue that
    // handles every incoming message one after another. One download that never ended stopped the whole queue: no client
    // message reached the CRM for hours. 60 s without a byte = the download fails and the queue goes on.
    options: { timeout: 60000 },
    getMessage: async (key) => (bridgeRef.current ? bridgeRef.current.getSentMessage(key) : undefined)   // retries: see bridge.js sentStore
  });
  sock.ev.on('creds.update', saveCreds);
  return sock;
}

async function wipeAuth() {
  fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  fs.mkdirSync(AUTH_DIR, { recursive: true });
}

const bridge = createBridge({
  crm, queue, makeSocket, wipeAuth, voiceHint, version: VERSION, stateDir: STATE_DIR, log: appLog,
  encodeMessage: (m) => Buffer.from(proto.Message.encode(proto.Message.fromObject(m)).finish()).toString('base64'),
  decodeMessage: (b) => proto.Message.decode(Buffer.from(b, 'base64')),
  renderQr: (qr) => QRCode.toDataURL(qr, { width: 360, margin: 2, errorCorrectionLevel: 'M' }),
  downloadHistory: (n, opts) => downloadHistory(n, Object.assign({ timeout: 60000 }, opts)),   // no download may hang forever
  // The first history chunk travels inside the message (deflated HistorySync); Baileys 6.7 cannot read it, see bridge.js inlineHistory.
  decodeInlineHistory: async (bytes) => {
    const sync = proto.HistorySync.decode(await promisify(inflate)(bytes));
    const mappings = sync.phoneNumberToLidMappings || [];
    return Object.assign(processHistoryMessage(sync), { mappings });
  },
  downloadMedia: (m, sock) => downloadMediaMessage(m, 'buffer', { options: { timeout: 60000 } }, { logger, reuploadRequest: sock.updateMediaMessage }),
  prepareVoice: (buf, mime) => prepareVoice(buf, mime, { log: logger }),
  watchdogMs: cfg.watchdogMinutes * 60000,
  // CRM command 'update': ask the supervisor (IPC) to update the code now; without a supervisor there is nothing to do.
  onUpdate: () => { if (typeof process.send === 'function' && process.connected) process.send({ cmd: 'update' }); else appLog.info('update: no supervisor to ask'); }
});

bridgeRef.current = bridge;
onBaileysError.fn = (o, m) => bridge.onDecryptError(o, m);
onBaileysInfo.fn = (o, m) => bridge.onBaileysInfo(o, m);
bridge.start();
// A planned stop (update, Остановить.cmd, the supervisor restarting us) lets the session files finish writing first: a key file
// cut in half makes that chat's messages undecryptable. The supervisor asks over IPC (on Windows a signal is a hard kill).
let stopping = false;
async function shutdown(why) {
  if (stopping) return;
  stopping = true;
  appLog.info(`stopping (${why})`);
  try { await bridge.stop(); } catch (e) { /* ignore */ }
  try { if (auth) await auth.flush(3000); } catch (e) { /* ignore */ }
  setTimeout(() => process.exit(0), 200);
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => shutdown(sig));
process.on('message', (m) => { if (m && m.cmd === 'stop') shutdown('asked by the supervisor'); });
process.on('disconnect', () => shutdown('the supervisor is gone'));
process.on('unhandledRejection', (e) => appLog.error('unhandledRejection: ' + short(e && e.message, 200)));
process.on('uncaughtException', (e) => { appLog.error('uncaughtException: ' + short(e && e.message, 200)); setTimeout(() => process.exit(1), 300); });
