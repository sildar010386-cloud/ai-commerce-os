// The connector core: owns the WhatsApp socket, turns its events into CRM events, executes the CRM outbox.
// All I/O is injected (socket factory, CRM client, queue, ffmpeg, clock), so it is testable with a fake socket.
import fs from 'node:fs';
import path from 'node:path';
import { short, describeUpdate } from './safelog.js';
import { mapMessage, undecryptedReason, STUB_CIPHERTEXT, mapUpdates, mapReceipts, selectHistory, mapChats, readContacts, lidPairOfKey, unwrap, toNum, phoneOfJid, MAX_MEDIA_BYTES, chatIdOf, HISTORY_CAP, HISTORY_DAYS, HISTORY_PER_CHAT } from './map.js';

// base64 of 64 bytes (0..100) -> Uint8Array, otherwise null
export function parseWave(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(b64)) return null;
  const buf = Buffer.from(b64, 'base64');
  if (buf.length !== 64 || buf.some((x) => x > 100)) return null;
  return new Uint8Array(buf);
}

const LOGGED_OUT = 401, FORBIDDEN = 403, REPLACED = 440, RESTART_REQUIRED = 515;
const REPLACED_BACKOFF_MS = 30000;
const NOTE_MEDIA_FAIL = 'не удалось загрузить файл — откройте на телефоне';
const HISTORY_BATCH = 15;
const SYNC_ON_DEMAND = 6;                 // proto HistorySyncType.ON_DEMAND
const ON_DEMAND_PER_CHAT = 1000;          // one on-demand answer holds one page (<= 50) of one chat
const EMPTY_CHATS_CAP = 8000;             // chats WITHOUT messages that a pairing sends to the CRM (one D1 row each)
// Full history (every chat of the phone): fewer messages per chat, so that the free D1 write limit (100 000 rows a day) holds for
// thousands of chats; older messages of one chat are loaded on demand.
const FULL_PER_CHAT = 20, FULL_CAP = 9000;
const FULL_REFUSED = new Set([400, 401, 403, 405, 428]);
const FULL_TRIES = 2;                     // refused this many times before the first open: back to the ordinary identity
const FULL_NOTICE = 'WhatsApp не принял режим полной истории, программа вернулась к обычному подключению. Отсканируйте новый QR-код.';
const REQ_KEEP_MS = 15 * 60000;           // an on-demand request nobody answered is forgotten after this

export function createBridge({
  crm, queue, makeSocket, wipeAuth, renderQr, downloadMedia, downloadHistory, decodeInlineHistory, prepareVoice, version, stateDir, voiceHint = { current: null },
  encodeMessage = (m) => m, decodeMessage = (m) => m,
  log = console, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random,
  now = Date.now, watchdogMs = 5 * 60000, watchTickMs = 15000, sleepGapMs = 60000, stuckMs = 3 * 60000,
  processingStuckMs = 3 * 60000, eventHoldMs = 45000,
  blobWaitMs = 60000, finalPassMs = 45000,
  onUpdate = null          // called when the CRM sends the 'update' command (the supervisor then updates the code and restarts us)
}) {
  let gen = 0, sock = null, state = 'connecting', ownPhone = '', ownName = '', ownLid = '';
  let lastCommandId = '';
  const info = (m) => { log.info && log.info(m); };
  const pending = new Set();   // event handlers still running
  // Hands Baileys' buffered events (the first ~20 s after a connect) to the handlers now: a socket that is replaced or
  // stopped otherwise takes them away with it.
  const drain = (s) => { try { if (s && s.ev && typeof s.ev.flush === 'function') s.ev.flush(); } catch (e) { /* ignore */ } };
  // A client id in the log: only the last 4 digits (the log may be shown to someone helping; numbers stay private).
  const maskId = (id) => { const d = String(id || '').replace(/\D/g, ''); return d.length > 4 ? '***' + d.slice(-4) : d || '?'; };
  let reconnectN = 0, relinking = false, stopped = false, historyCount = 0, pollTimer = null, beatTimer = null, watchTimer = null;
  let lastActivity = now(), lastTick = now(), stateSince = now(), wsHooked = false;
  let lastStep = '', heldSince = 0;
  const decryptFails = { own: 0, client: 0, other: 0 };
  const sentIds = new Map();      // message ids we sent ourselves (their echo must not be reported as "sent from the phone")
  // The content of the messages we sent, kept for WhatsApp's retry requests: a device of the client (or our own phone)
  // that cannot decrypt a message asks for it again, and Baileys resends it only if getMessage returns it. Without this
  // the client saw «Ожидание сообщения» forever and the phone one grey tick (07.11). Kept in sent.json: 500 messages, 7 days.
  const sentFile = stateDir ? path.join(stateDir, 'sent.json') : '';
  const SENT_KEEP = 500, SENT_DAYS_MS = 7 * 86400000;
  const sentStore = new Map();   // message id -> {at, m: encoded message}
  try {
    if (sentFile && fs.existsSync(sentFile)) {
      for (const [id, v] of Object.entries(JSON.parse(fs.readFileSync(sentFile, 'utf8')) || {})) if (v && v.m && now() - v.at < SENT_DAYS_MS) sentStore.set(id, v);
    }
  } catch (e) { /* ignore */ }
  const saveSent = () => {
    try {
      if (!sentFile) return;
      fs.writeFileSync(sentFile + '.tmp', JSON.stringify(Object.fromEntries(sentStore)));
      fs.renameSync(sentFile + '.tmp', sentFile);
    } catch (e) { /* ignore */ }
  };
  const rememberSent = (id, message) => {
    try {
      sentStore.delete(id);
      sentStore.set(id, { at: now(), m: encodeMessage(message) });
      while (sentStore.size > SENT_KEEP) sentStore.delete(sentStore.keys().next().value);
      saveSent();
    } catch (e) { log.warn && log.warn('sent store failed: ' + short(e && e.message, 100)); }
  };
  // Baileys' getMessage(key): our own message for a retry, else undefined.
  const getSentMessage = (key) => {
    const v = key && key.id ? sentStore.get(String(key.id)) : null;
    if (!v) return undefined;
    try { info(`retry: resending our message to ${maskId(String(key.remoteJid || '').split('@')[0])}`); return decodeMessage(v.m); } catch (e) { return undefined; }
  };
  // The full-history identity belongs to the session: it must survive a restart of the program, so it is kept in fullsync.json.
  const fullFile = stateDir ? path.join(stateDir, 'fullsync.json') : '';
  let fullSync = false, fullOpened = false, fullFails = 0, fullNotice = '';
  try { if (fullFile && fs.existsSync(fullFile)) { fullSync = true; fullOpened = JSON.parse(fs.readFileSync(fullFile, 'utf8')).opened === true; } } catch (e) { /* ignore */ }
  const setFullSync = (on, opened = false) => {
    fullSync = on; fullOpened = opened; fullFails = 0;
    try { if (fullFile) { if (on) fs.writeFileSync(fullFile, JSON.stringify({ opened })); else fs.rmSync(fullFile, { force: true }); } } catch (e) { /* ignore */ }
  };
  const doneOutbox = new Map();   // outbox id -> extMsgId, protects against double sending when an ack got lost
  const lids = new Set();
  const pendingBlobs = new Set();  // history-sync blobs being downloaded by harvestHistory: messaging-history.set waits for them
  const historyReqs = new Map();   // on-demand request id -> {outboxId, chatJid, anchorTs, at}
  const chatsSent = new Set();     // chats already announced to the CRM without messages
  let finalTimer = null, emptyChats = 0;
  const lidPn = new Map();        // anonymous @lid user -> real phone number (history, contacts, live messages); kept in lidmap.json
  const names = new Map();        // wa id -> name from the phone book / push names
  const lidFile = stateDir ? path.join(stateDir, 'lids.json') : '';
  const mapFile = stateDir ? path.join(stateDir, 'lidmap.json') : '';
  try {
    if (mapFile && fs.existsSync(mapFile)) {
      const o = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      for (const [k, v] of Object.entries(o && typeof o === 'object' ? o : {})) if (/^\d{5,20}$/.test(k) && /^\d{7,15}$/.test(String(v))) lidPn.set(k, String(v));
    }
  } catch (e) { /* ignore */ }
  // Messages that reach the phone while this connector is offline (laptop off / asleep) are delivered on reconnect as
  // messages.upsert type 'append' (Baileys: node.attrs.offline). They are NEW messages, not history: anything newer than the
  // last moment we were online is handled as live (source detection, unread). The moment is kept in online.json.
  const onlineFile = stateDir ? path.join(stateDir, 'online.json') : '';
  let lastOnline = 0, liveSince = 0;
  // Online = connected AND WhatsApp has handed over everything it kept for us (receivedPendingNotifications). Field report
  // 2026-12-26: the moment moved on every minute while that backlog was stuck, so its messages would have come in as old history.
  // A file without v: 2 was written that way and may be too late: once, a week is taken off (stored ids are never doubled).
  let offlineDone = false, openAt = 0, backlogNotice = '';
  try {
    const o = onlineFile && fs.existsSync(onlineFile) ? JSON.parse(fs.readFileSync(onlineFile, 'utf8')) : {};
    lastOnline = Number(o.at) || 0;
    if (lastOnline && o.v !== 2) lastOnline -= 7 * 86400e3;
  } catch (e) { lastOnline = 0; }
  const markOnline = () => {
    if (!offlineDone) return;
    lastOnline = now();
    try { if (onlineFile) fs.writeFileSync(onlineFile, JSON.stringify({ at: lastOnline, v: 2 })); } catch (e) { /* ignore */ }
  };
  const forgetOnline = () => {
    lastOnline = 0; liveSince = 0;
    try { if (onlineFile && fs.existsSync(onlineFile)) fs.unlinkSync(onlineFile); } catch (e) { /* ignore */ }
  };
  const OFFLINE_MARGIN_MS = 15 * 60000;
  const BACKLOG_MS = 10 * 60000;
  const BACKLOG_NOTICE = 'WhatsApp ещё не отдал сообщения, накопившиеся без связи: новые могут не приходить. Перезапустите программу; если не помогло, пришлите connector.log.';
  const isLiveUpsert = (type, m) => {
    if (type === 'notify') return true;
    if (type !== 'append' || !liveSince) return false;
    const ts = toNum(m && m.messageTimestamp) * 1000;
    return ts > 0 && ts >= liveSince - OFFLINE_MARGIN_MS;
  };
  const saveMap = () => {
    try {
      if (!mapFile) return;
      const tmp = mapFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(lidPn)));
      fs.renameSync(tmp, mapFile);
    } catch (e) { /* ignore */ }
  };
  try { if (lidFile && fs.existsSync(lidFile)) JSON.parse(fs.readFileSync(lidFile, 'utf8')).forEach((x) => lids.add(String(x))); } catch (e) { /* ignore */ }

  const rememberLid = (waId) => {
    if (lids.has(waId)) return;
    lids.add(waId);
    try { if (lidFile) fs.writeFileSync(lidFile, JSON.stringify([...lids].slice(-5000))); } catch (e) { /* ignore */ }
  };
  const trim = (map) => { while (map.size > 500) map.delete(map.keys().next().value); };
  const postState = async (extra) => {
    try {
      const le = queue && typeof queue.lastError === 'function' ? { lastError: queue.lastError() || fullNotice || backlogNotice } : {};
      await crm.state(Object.assign({ state, version }, ownPhone && state === 'open' ? { phone: ownPhone, name: ownName } : {}, le, extra));
    }
    catch (e) { log.warn && log.warn('state post failed: ' + e.message); }
  };
  const readOwn = () => {
    const u = sock && sock.user;
    if (u && u.id) { ownPhone = phoneOfJid(u.id); ownName = String(u.name || u.verifiedName || ''); }
    if (u && u.lid) ownLid = String(u.lid).split('@')[0].split(':')[0];
  };

  /* ---------- connection lifecycle ---------- */
  async function connect() {
    if (stopped) return;
    drain(sock);
    const my = ++gen;
    let s;
    try { s = await makeSocket({ full: fullSync }); }
    catch (e) { log.error && log.error('socket start failed: ' + e.message); return scheduleReconnect(my); }
    if (my !== gen) { try { s.end && s.end(undefined); } catch (e) { /* ignore */ } return; }
    sock = s;
    lastActivity = now(); stateSince = now(); lastStep = ''; heldSince = 0;
    offlineDone = false; openAt = 0;
    timeProcessing(s);
    const guard = (fn) => (arg) => {
      if (my !== gen) return;
      const p = Promise.resolve().then(() => fn(arg)).catch((e) => log.error && log.error('handler failed: ' + (e && e.message)));
      pending.add(p); p.finally(() => pending.delete(p));
    };
    s.ev.on('connection.update', guard((u) => onConnection(my, u)));
    s.ev.on('messages.upsert', guard(onUpsert));
    s.ev.on('messaging-history.set', guard(onHistory));
    s.ev.on('contacts.upsert', guard(onContacts));
    s.ev.on('contacts.update', guard(onContacts));
    s.ev.on('chats.phoneNumberShare', guard((x) => { // a customer shared the phone behind his lid
      const r = readContacts({ contacts: [{ id: x && x.lid, jid: x && x.jid }] });
      readOwn();
      return announce(learnPairs([...r.lidPn].map(([lid, phone]) => ({ lid, phone }))));
    }));
    s.ev.on('messages.update', guard((u) => emit(mapUpdates(u, ownPhone))));
    s.ev.on('message-receipt.update', guard((u) => emit(mapReceipts(u, ownPhone))));
    // Any frame from WhatsApp (the keep-alive answers come every ~30 s) proves the connection is alive.
    wsHooked = !!(s.ws && typeof s.ws.on === 'function');
    if (wsHooked) for (const ev of ['message', 'ping', 'pong']) s.ws.on(ev, guard(() => { lastActivity = now(); }));
  }

  // Baileys handles every incoming message, receipt and notification one after another (its processingMutex) and acks each
  // to WhatsApp only once it is handled. Field report 2026-11-10: one task hung after a connect (the history / app-state sync);
  // nothing behind it was handled - no client message reached us, our phone's and the clients' retry requests were never
  // answered (CRM messages stayed «waiting for this message»), and 50 minutes later WhatsApp closed the connection itself
  // («Stream Errored (ack)»). The frames kept coming, so the silence watchdog saw nothing. We time the running task.
  function timeProcessing(s) {
    const pm = s && s.processingMutex;
    if (!pm || typeof pm.mutex !== 'function' || pm.bikasTimed) return;
    const orig = pm.mutex.bind(pm);
    pm.mutex = (code) => orig(async () => {
      s.bikasBusySince = now();
      try { return await code(); }
      finally { s.bikasBusySince = 0; }
    });
    pm.bikasTimed = true;
  }

  // The few Baileys info lines that tell where a connect is: written to the log, and the last one is named when the queue hangs.
  const STEP_LOG = /AwaitingInitialSync|Transitioned to Syncing|History sync skipped|Doing app state sync|App state sync complete|App state sync key arrived|handled \d+ offline|^offline (preview|batch): |failed to sync state/;
  const STEP_KEEP = /resyncing \S+ from|restored state of|synced \S+ to/;
  function onBaileysInfo(o, m) {
    const text = typeof m === 'string' ? m : typeof o === 'string' ? o : '';
    if (!text) return;
    const logIt = STEP_LOG.test(text);
    if (!logIt && !STEP_KEEP.test(text)) return;
    lastStep = short(text, 80);
    if (logIt) info('baileys: ' + lastStep);
  }

  // The socket is dead but nobody told us (laptop slept, Wi-Fi changed, router dropped the connection): start over.
  async function forceReconnect(reason) {
    if (stopped || relinking) return;
    log.warn && log.warn('watchdog: reconnecting (' + reason + ')');
    drain(sock);
    gen++;
    try { sock && sock.end && sock.end(undefined); } catch (e) { /* ignore */ }
    reconnectN = 0; state = 'closed'; stateSince = now();
    await connect();
  }
  let seenState = state;
  function watchdogTick() {
    const t = now(), gap = t - lastTick;
    if (state !== seenState) { seenState = state; stateSince = t; }
    lastTick = t;
    if (stopped || relinking) return;
    if (gap > sleepGapMs) return forceReconnect('woke up after ' + Math.round(gap / 1000) + ' s');
    reportDecryptFails();
    const busy = (sock && sock.bikasBusySince) || 0;
    if (state === 'open' && busy && t - busy > processingStuckMs) {
      return forceReconnect(`WhatsApp message processing stuck for ${Math.round((t - busy) / 1000)} s${lastStep ? ', last step: ' + lastStep : ''}`);
    }
    // Baileys keeps events back while it syncs and releases them itself; when a step forgets to (seen: messages handled after
    // the sync stayed held until the next reconnect, 29 minutes later), we release them once its queue is idle.
    const ev = sock && sock.ev;
    if (state === 'open' && !busy && ev && typeof ev.isBuffering === 'function' && ev.isBuffering()) {
      if (!heldSince) heldSince = t;
      else if (t - heldSince >= eventHoldMs) { info(`baileys held events back for ${Math.round((t - heldSince) / 1000)} s: released`); heldSince = 0; drain(sock); }
    } else heldSince = 0;
    // Connected, but the messages kept while we were offline are not all here: said in the CRM instead of a silent «подключён».
    if (state === 'open' && !offlineDone && !backlogNotice && openAt && t - openAt > BACKLOG_MS) {
      backlogNotice = BACKLOG_NOTICE;
      log.warn && log.warn(`WhatsApp has not handed over the messages of the offline period for ${Math.round((t - openAt) / 60000)} min`);
      postState();
    }
    if (state === 'open' && wsHooked && t - lastActivity > watchdogMs) return forceReconnect('no frames for ' + Math.round((t - lastActivity) / 1000) + ' s');
    if ((state === 'connecting' || state === 'closed') && t - stateSince > stuckMs) return forceReconnect('stuck in ' + state);
  }

  async function scheduleReconnect(my, ms) {
    if (stopped || my !== gen) return;
    const delay = ms != null ? ms : Math.min(60000, 2000 * 2 ** Math.min(reconnectN, 5));
    reconnectN++;
    info(`conn: reconnect in ${Math.round(delay / 1000)} s (attempt ${reconnectN})`);
    await sleep(delay);
    if (stopped || my !== gen) return;
    try { sock && sock.end && sock.end(undefined); } catch (e) { /* ignore */ }
    return connect();
  }

  async function onConnection(my, u) {
    info('conn: ' + describeUpdate(u));
    if (u.qr) {
      state = 'qr';
      let png = '';
      try { png = await renderQr(u.qr); } catch (e) { log.error && log.error('qr render failed'); }
      if (png) await postState({ qr: png });
    }
    if (u.connection === 'connecting' && state !== 'qr') state = 'connecting';
    if (u.receivedPendingNotifications === true) {
      offlineDone = true; backlogNotice = '';
      if (state === 'open') markOnline();
    }
    if (u.connection === 'open') {
      openAt = now();
      readOwn();
      info(`conn: open as +${ownPhone || '?'}${fullSync ? ' (full history)' : ''}`);
      fullNotice = '';
      if (fullSync && !fullOpened) setFullSync(true, true);
      state = 'open'; reconnectN = 0; historyCount = 0;
      liveSince = lastOnline;          // 0 right after pairing: what WhatsApp then sends is history
      if (liveSince) info(`conn: messages since ${new Date(liveSince).toISOString()} (offline period) count as new`);
      markOnline();
      await postState();
      queue.flush();
    }
    if (u.connection === 'close') {
      const err = u.lastDisconnect && u.lastDisconnect.error;
      const code = err && err.output && err.output.statusCode;
      if (relinking) return;
      if (fullSync && !fullOpened && FULL_REFUSED.has(code) && ++fullFails >= FULL_TRIES) {
        log.warn && log.warn(`full history: refused by WhatsApp (code ${code}), back to the ordinary connection`);
        setFullSync(false);
        fullNotice = FULL_NOTICE;
        return freshStart(my, 'logged_out');
      }
      if (fullSync && !fullOpened && FULL_REFUSED.has(code)) { state = 'closed'; return scheduleReconnect(my, 1000); }
      if (code === LOGGED_OUT) return freshStart(my, 'logged_out');
      if (code === REPLACED) {
        // Another connector (or WhatsApp Web session of this device) took the session over: do not fight it, wait.
        log.error && log.error(`conn: SESSION REPLACED (440): another copy of the program is using this WhatsApp session; waiting ${REPLACED_BACKOFF_MS / 1000} s`);
        state = 'replaced';
        await postState({ reason: code });
        return scheduleReconnect(my, REPLACED_BACKOFF_MS);
      }
      if (code === FORBIDDEN) { state = 'banned'; await postState({ reason: code }); return scheduleReconnect(my, 5 * 60000); }
      state = 'closed';
      await postState({ reason: code || 0 });
      return scheduleReconnect(my, code === RESTART_REQUIRED ? 500 : undefined);
    }
  }

  // The phone removed this linked device (or the number is gone): forget the session and show a new QR.
  async function freshStart(my, reason) {
    info(`conn: ${reason}: wiping the session, a new QR will follow`);
    if (fullSync) setFullSync(false);      // the next QR is an ordinary one
    state = reason; ownPhone = ''; ownName = '';
    await postState();
    try { await wipeAuth(); } catch (e) { log.error && log.error('wipe auth failed: ' + e.message); }
    forgetOnline();
    return scheduleReconnect(my, 1000);
  }

  async function relink(commandId = '', full = false) {
    if (relinking) return;
    relinking = true; drain(sock); gen++;
    info(`relink: command received${commandId ? ' (' + commandId + ')' : ''}, socket state was ${state}${full ? ', full history' : ''}`);
    // Acknowledge first: the CRM keeps the command pending until it hears this (a duplicate process cannot swallow it silently).
    state = 'relinking';
    await postState(commandId ? { commandId } : {});
    try { if (sock && sock.logout) { await Promise.race([sock.logout(), sleep(8000)]); info('relink: logout done'); } }
    catch (e) { info('relink: logout failed (' + short(e && e.message, 100) + '), continuing'); /* the phone may already be gone */ }
    try { sock && sock.end && sock.end(undefined); } catch (e) { /* ignore */ }
    forgetOnline();
    try { await wipeAuth(); info('relink: auth wiped'); } catch (e) { log.error && log.error('relink: wipe auth failed: ' + short(e && e.message, 150)); }
    setFullSync(full); fullNotice = '';
    state = 'logged_out'; ownPhone = ''; ownName = ''; reconnectN = 0;
    await postState();
    relinking = false;
    info('relink: starting a new socket (a QR should follow)');
    return connect();
  }

  /* ---------- inbound ---------- */
  async function emit(events) {
    const list = events.filter((e) => e && e.numberPhone);
    if (list.length) { busyAt = now(); await queue.push(list); }
  }

  async function withMedia(mapped, m) {
    const { event, media } = mapped;
    if (!media) return event;
    try {
      const buf = await downloadMedia(m, sock);
      if (!buf || !buf.length) throw new Error('empty');
      if (buf.length > MAX_MEDIA_BYTES) { event.msg.body = 'файл больше 1,5 МБ — откройте на телефоне'; return event; }
      const mime = (event.msg.mime || media.mime || 'application/octet-stream');
      const up = await crm.uploadMedia(mime, buf);
      if (up && up.id) event.msg.mediaRef = String(up.id);
      else event.msg.body = NOTE_MEDIA_FAIL;
    } catch (e) {
      log.warn && log.warn('media failed: ' + (e && e.message));
      event.msg.body = NOTE_MEDIA_FAIL;
    }
    return event;
  }

  async function onUpsert(u) {
    readOwn();
    if (!ownPhone) return;
    const min = Math.floor(Date.now() / 1000) - HISTORY_DAYS * 86400;
    let offlineNew = 0;
    const later = [];   // history-like messages: sent together at the end
    // The history-sync notification itself arrives here: Baileys drops the lid -> phone table of that blob, we read it ourselves.
    for (const m0 of u.messages || []) { const hp = harvestHistory(m0); if (hp) hp.catch(() => {}); }
    const pairs = [];
    for (const m0 of u.messages || []) { const p = m0 && lidPairOfKey(m0.key); if (p) pairs.push(p); }
    if (pairs.length) await announce(learnPairs(pairs));
    for (const m0 of u.messages || []) {
      if (m0 && m0.key && m0.key.fromMe && sentIds.has(m0.key.id)) continue;
      const live = isLiveUpsert(u.type, m0);
      if (live && u.type === 'append') offlineNew++;
      const m = withPhone(m0);
      const mapped = mapMessage(m, { ownPhone, ownLid, kind: live ? 'auto' : 'history', allowAppend: live });
      const why = undecryptedReason(m0);
      if (why && m0.key && !m0.key.fromMe) info(`in: ${mapped ? maskId(mapped.event.waId) : '(not a client chat)'} NOT DECRYPTED (${why}), ${u.type}${mapped ? ': placeholder sent' : ''}`);
      if (!mapped) continue;
      if (mapped.chat.lid) rememberLid(mapped.chat.waId);
      if (mapped.undecrypted) { await emit([mapped.event]); continue; }
      if (!live) { if (mapped.event.msg.ts >= min) later.push(mapped.event); continue; }
      // A live message is queued (written to disk) right away, one by one: nothing waits for the media of another message.
      if (mapped.event.kind === 'message') info(`in: ${maskId(mapped.event.waId)} ${mapped.event.msg.type}${u.type === 'append' ? ' (offline)' : ''}`);
      await emit([await withMedia(mapped, m)]);
    }
    if (offlineNew) info(`upsert: ${offlineNew} message(s) received while offline, handled as new`);
    await emit(later);
  }

  // A @lid chat whose phone number we know is stored under the phone (so it is the same client as in the phone's chat list).
  const withPhone = (m) => {
    const key = m && m.key;
    if (!key || typeof key.remoteJid !== 'string' || !key.remoteJid.endsWith('@lid') || key.remoteJidAlt) return m;
    const pn = lidPn.get(key.remoteJid.split('@')[0].split(':')[0]);
    return pn ? Object.assign({}, m, { key: Object.assign({}, key, { remoteJidAlt: pn + '@s.whatsapp.net' }) }) : m;
  };
  // Remembers lid -> phone pairs; returns the NEW ones.
  const learnPairs = (pairs) => {
    const fresh = [];
    for (const { lid, phone } of pairs) {
      if (!lid || !phone || lid === phone || lidPn.get(lid) === phone) continue;
      lidPn.set(lid, phone);
      fresh.push({ lid, phone });
    }
    if (fresh.length) {
      while (lidPn.size > 50000) lidPn.delete(lidPn.keys().next().value);
      saveMap();
    }
    return fresh;
  };
  // New pairs -> 'alias' events: the CRM moves a chat it already holds under the lid to the phone contact.
  const announce = async (fresh) => {
    if (!fresh.length || !ownPhone) return;
    for (let i = 0; i < fresh.length; i += HISTORY_BATCH) {
      await emit(fresh.slice(i, i + HISTORY_BATCH).map((p) => ({ kind: 'alias', numberPhone: ownPhone, lid: p.lid, phone: p.phone })));
    }
  };
  const learn = (payload) => {
    const r = readContacts(payload);
    r.names.forEach((v, k) => names.set(k, v));
    r.fresh = learnPairs([...r.lidPn].map(([lid, phone]) => ({ lid, phone })));
    return r;
  };

  const harvested = new Set();
  // Starts the download of the blob of a history-sync notification (our own copy: Baileys drops its lid -> phone table) and records the
  // promise: Baileys emits messaging-history.set BEFORE this finishes, and onHistory must know the phones before it sends chats.
  function harvestHistory(m) {
    const c = unwrap(m && m.message);
    const n = c && c.protocolMessage && c.protocolMessage.historySyncNotification;
    const inline = n && n.initialHistBootstrapInlinePayload;
    if (inline && inline.length) return inlineHistory(inline, String((m.key && m.key.id) || inline.length));
    if (!n || typeof downloadHistory !== 'function' || !(n.directPath || n.url)) return null;
    const type = toNum(n.syncType);
    if (type === 1 || type === 4) return null;                   // INITIAL_STATUS_V3, PUSH_NAME: no chats
    const key = String(n.directPath || n.url) + ':' + type;
    if (harvested.has(key)) return null;
    harvested.add(key);
    const p = harvestBlob(n, type);
    pendingBlobs.add(p);
    p.finally(() => pendingBlobs.delete(p)).catch(() => {});
    return p;
  }
  // Field report 2026-12-24: the first chunk (INITIAL_BOOTSTRAP, the chat list) comes inside the message itself. Baileys 6.7 asks for
  // that but cannot read it ("Cannot derive from empty media key"), so the chats were lost. Baileys emits no messaging-history.set for it.
  async function inlineHistory(bytes, id) {
    if (typeof decodeInlineHistory !== 'function' || harvested.has('inline:' + id)) return;
    harvested.add('inline:' + id);
    try {
      const h = await decodeInlineHistory(bytes);
      const r = readContacts({ mappings: h.mappings });
      const fresh = learnPairs([...r.lidPn].map(([lid, phone]) => ({ lid, phone })));
      info(`history inline: syncType ${h.syncType}, ${(h.chats || []).length} chats, ${(h.mappings || []).length} lid mappings, ${bytes.length} bytes`);
      readOwn();
      await announce(fresh);
      await onHistory(h);
    } catch (e) { log.warn && log.warn('inline history failed: ' + short(e && e.message, 100)); }
  }
  async function harvestBlob(n, type) {
    try {
      const data = await downloadHistory(n, {});
      const r = readContacts({
        chats: (data.conversations || []).map((x) => ({ id: x.id, pnJid: x.pnJid, lidJid: x.lidJid })),
        contacts: (data.pushnames || []).map((x) => ({ id: x.id, notify: x.pushname })),
        mappings: data.phoneNumberToLidMappings
      });
      r.names.forEach((v, k) => { if (!names.has(k)) names.set(k, v); });
      const fresh = learnPairs([...r.lidPn].map(([lid, phone]) => ({ lid, phone })));
      info(`history blob: syncType ${type}, ${(data.conversations || []).length} chats, ${(data.phoneNumberToLidMappings || []).length} lid mappings, ${fresh.length} new, ${lidPn.size} known`);
      readOwn();
      await announce(fresh);
    } catch (e) { log.warn && log.warn('history blob failed: ' + short(e && e.message, 100)); }
  }
  const contactEvents = (r, skip) => {
    const out = [];
    r.names.forEach((name, waId) => { if (!skip.has(waId) && waId.length >= 5) out.push({ kind: 'contact', numberPhone: ownPhone, waId, profileName: name }); });
    return out;
  };

  async function onContacts(list) {
    readOwn();
    if (!ownPhone || !Array.isArray(list)) return;
    const found = learn({ contacts: list });
    await announce(found.fresh);
    const evs = contactEvents(found, new Set());
    for (let i = 0; i < evs.length; i += HISTORY_BATCH) await emit(evs.slice(i, i + HISTORY_BATCH));
  }

  // WhatsApp sends the old chats once, right after linking: a few messaging-history.set events (RECENT / FULL / PUSH_NAME).
  // The notification of a history chunk arrives in messages.upsert right AFTER Baileys emitted messaging-history.set for it. Wait one
  // tick (so onUpsert has started the blob download), then for every pending download (at most blobWaitMs).
  async function waitBlobs() {
    await new Promise((r) => setImmediate(r));
    if (!pendingBlobs.size) return;
    let timer;
    const timeout = new Promise((r) => { timer = setTimeout(r, blobWaitMs); });
    await Promise.race([Promise.allSettled([...pendingBlobs]), timeout]);
    clearTimeout(timer);
  }
  // End of a pairing sync (no more chunks for a while): every lid we ever sent to the CRM as a lid-only chat is announced once more
  // with its phone, so rows whose earlier alias batches were lost or came too late are merged now. Idempotent on the CRM side.
  function scheduleFinalPass() {
    clearTimeout(finalTimer);
    finalTimer = setTimeout(() => { finalPass().catch((e) => log.warn && log.warn('final alias pass failed: ' + short(e && e.message, 100))); }, finalPassMs);
    if (finalTimer.unref) finalTimer.unref();
  }
  async function finalPass() {
    readOwn();
    if (!ownPhone || stopped) return;
    const pairs = [];
    for (const lid of lids) { const phone = lidPn.get(lid); if (phone) pairs.push({ lid, phone }); }
    info(`final alias pass: ${pairs.length} of ${lids.size} lid chats have a known phone`);
    await announce(pairs);
  }

  async function onHistory(h) {
    await waitBlobs();
    if (stopped) return;
    readOwn();
    if (!ownPhone) return;
    const found = learn(h);
    await announce(found.fresh);
    // ON_DEMAND = the phone's answer to fetchMessageHistory (a page of ONE chat, no cap, no age limit: it was asked for)
    const onDemand = !!h.peerDataRequestSessionId || toNum(h.syncType) === SYNC_ON_DEMAND;
    const cap = fullSync ? FULL_CAP : HISTORY_CAP;
    const room = onDemand ? ON_DEMAND_PER_CHAT : cap - historyCount;
    const events = [];
    if (room > 0) {
      const picked = selectHistory((h.messages || []).map(withPhone), { days: onDemand ? 36500 : HISTORY_DAYS, cap: room, perChat: fullSync && !onDemand ? FULL_PER_CHAT : HISTORY_PER_CHAT });
      for (const m of picked) {
        const mapped = mapMessage(m, { ownPhone, kind: 'history' });
        if (!mapped) continue;
        if (mapped.chat.lid) rememberLid(mapped.chat.waId);
        if (m.key.fromMe && sentIds.has(m.key.id)) continue;
        const ev = mapped.event;
        ev.profileName = names.get(ev.waId) || ev.profileName || '';
        events.push(ev);
      }
      if (!onDemand) historyCount += events.length;
    }
    const withMsgs = new Set(events.filter((e) => e.profileName).map((e) => e.waId));
    const all = events.concat(contactEvents(found, withMsgs));
    // Chats of the phone that came without messages (or beyond the cap): contact only, of any age (the client base needs old clients
    // too). WhatsApp Web loads their messages on demand.
    let empty = 0;
    if (!onDemand) {
      const have = new Set(events.map((e) => e.waId));
      have.forEach((w) => chatsSent.add(w));
      for (const ce of mapChats(h.chats, ownPhone, lidPn)) {
        if (have.has(ce.waId) || chatsSent.has(ce.waId)) continue;
        if (emptyChats >= EMPTY_CHATS_CAP) break;
        ce.profileName = names.get(ce.waId) || ce.profileName;
        chatsSent.add(ce.waId); emptyChats++; empty++;
        all.push(ce);
      }
    }
    let answered = '';
    if (onDemand) {
      const sid = String(h.peerDataRequestSessionId || '');
      const key = historyReqs.has(sid) ? sid : (historyReqs.keys().next().value);   // an id we do not know: the oldest request is the one answered
      const rq = key === undefined ? null : historyReqs.get(key);
      if (rq) {
        historyReqs.delete(key);
        all.push({ kind: 'history_result', numberPhone: ownPhone, outboxId: rq.outboxId, chatJid: rq.chatJid, anchorTs: rq.anchorTs });
        answered = ` (request ${rq.outboxId} answered)`;
      }
    }
    info(`history: ${events.length} messages from ${new Set(events.map((e) => e.waId)).size} chats, ${empty} chats without messages, ${(h.contacts || []).length} contacts, syncType ${h.syncType}, progress ${h.progress}, total kept ${historyCount}/${cap}${onDemand ? ', on demand' + answered : ''}`);
    for (let i = 0; i < all.length; i += HISTORY_BATCH) await emit(all.slice(i, i + HISTORY_BATCH));
    if (!onDemand) scheduleFinalPass();
  }

  /* ---------- outbox ---------- */
  // {seconds, waveform: Uint8Array(64)} from an outbox item, or null when the CRM did not send valid ones.
  const voiceWaveOf = (item) => {
    const w = parseWave(item && item.waveform), seconds = Math.round(Number(item && item.seconds));
    return w && seconds >= 1 && seconds <= 3600 ? { seconds, waveform: w } : null;
  };
  const jidFor = (to, item) => `${to}@${(item && item.lid === true) || lids.has(to) ? 'lid' : 's.whatsapp.net'}`;

  async function sendItem(item) {
    const id = item && Number(item.id);
    if (!id) return;
    if (doneOutbox.has(id)) { await crm.ack({ id, ok: true, extMsgId: doneOutbox.get(id) }).catch(() => {}); return; }
    if (item.type === 'history') return requestHistory(item, id);
    // A human-like pause before every message.
    await sleep(1000 + Math.floor(random() * 2000));
    let ack;
    try {
      const to = String(item.to || '').replace(/\D/g, '');
      if (to.length < 5 || to.length > 20) throw new Error('bad recipient');
      let content, wave = null;
      if (item.type === 'text') {
        if (!item.text) throw new Error('empty text');
        content = { text: String(item.text) };
      } else if (item.type === 'voice') {
        const media = await crm.getMedia(item.mediaRef);
        content = await prepareVoice(media.buffer, media.mime);
        wave = voiceWaveOf(item);
        if (wave && content.ptt) content.seconds = wave.seconds;
      } else if (item.type === 'image') {
        const media = await crm.getMedia(item.mediaRef);
        content = { image: media.buffer };
        if (item.text) content.caption = String(item.text);
        const mt = String(media.mime || '').split(';')[0].trim();
        if (/^image\//.test(mt)) content.mimetype = mt;
      } else throw new Error('unsupported type');
      if (state !== 'open' || !sock) throw new Error('not connected');
      // Baileys overwrites `waveform` of a voice note with its own (which needs an optional package we do not install) -> the hint
      // is applied by patchMessageBeforeSending in index.js right before the message is encrypted.
      voiceHint.current = wave && content.ptt ? wave : null;
      let res;
      const jid = jidFor(to, item);
      try {
        try { res = await sock.sendMessage(jid, content); } finally { voiceHint.current = null; }
      } catch (e1) {
        // After WhatsApp's LID migration some users reject the phone JID; their @lid JID still works.
        const m1 = String(e1 && e1.message ? e1.message : e1);
        if (!jid.endsWith('@s.whatsapp.net') || !/bad-request|not-acceptable|item-not-found|forbidden/i.test(m1)) throw e1;
        let lid = String(item.lidAlt || '').replace(/\D/g, '');
        if (!/^\d{5,20}$/.test(lid)) {
          lid = '';
          for (const [k, v] of lidPn) if (v === to) lid = k;
        }
        if (!lid) throw new Error(`${m1} (no lid known)`);
        try {
          voiceHint.current = wave && content.ptt ? wave : null;
          try { res = await sock.sendMessage(`${lid}@lid`, content); } finally { voiceHint.current = null; }
        } catch (e2) {
          throw new Error(`${m1}; lid: ${String(e2 && e2.message ? e2.message : e2)}`);
        }
        info('sent to lid after bad-request');
      }
      const ext = res && res.key && res.key.id ? String(res.key.id) : '';
      if (ext) { sentIds.set(ext, Date.now()); trim(sentIds); }
      if (ext && res.message) rememberSent(ext, res.message);
      doneOutbox.set(id, ext); trim(doneOutbox);
      ack = { id, ok: true, extMsgId: ext };
    } catch (e) {
      ack = { id, ok: false, error: String(e && e.message ? e.message : e).slice(0, 200) };
    }
    try { await crm.ack(ack); } catch (e) { log.warn && log.warn('ack failed: ' + e.message); }
  }

  // «Load older messages»: ask the phone for a page before the oldest message we hold, like WhatsApp Web. The answer is a separate
  // messaging-history.set (syncType ON_DEMAND) handled by onHistory; here only the request is sent and acknowledged.
  async function requestHistory(item, id) {
    let ack;
    try {
      const jid = String(item.chatJid || '');
      const o = item.oldest && typeof item.oldest === 'object' ? item.oldest : null;
      const tsMs = Math.round(Number(o && o.tsMs));
      const mid = o && o.id != null ? String(o.id) : '';
      if (!/^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(jid)) throw new Error('bad chat');
      // the anchor is the oldest message we hold; a chat without messages is asked "before its last message time" (best effort)
      if (!o || !(tsMs > 0) || (!mid && item.bestEffort !== true)) throw new Error('no anchor');
      if (state !== 'open' || !sock || typeof sock.fetchMessageHistory !== 'function') throw new Error('not connected');
      const count = Math.max(1, Math.min(50, Math.round(Number(item.count)) || 50));
      const reqId = await sock.fetchMessageHistory(count, { remoteJid: jid, fromMe: o.fromMe === true, id: mid }, tsMs);
      const rid = reqId ? String(reqId) : '';
      const at = now();
      for (const [k, v] of historyReqs) if (at - v.at > REQ_KEEP_MS) historyReqs.delete(k);
      historyReqs.set(rid || 'req' + id, { outboxId: id, chatJid: jid, anchorTs: Math.floor(tsMs / 1000), at });
      doneOutbox.set(id, rid); trim(doneOutbox);
      ack = { id, ok: true, extMsgId: rid };
    } catch (e) {
      ack = { id, ok: false, error: String(e && e.message ? e.message : e).slice(0, 200) };
    }
    try { await crm.ack(ack); } catch (e) { log.warn && log.warn('ack failed: ' + e.message); }
  }

  // Questions to the CRM «anything to send?»: every 3 s while people are writing, every 8 s after 2 quiet minutes. The free plan of the
  // CRM allows 100 000 requests a day; two phones at 3 s used 57 600 of them around the clock.
  const POLL_FAST_MS = 3000, POLL_IDLE_MS = 8000, POLL_BUSY_MS = 2 * 60000;
  let busyAt = now();
  const pollDelay = () => (now() - busyAt < POLL_BUSY_MS ? POLL_FAST_MS : POLL_IDLE_MS);

  let polling = false;
  async function pollOnce() {
    if (polling || stopped) return;
    polling = true;
    try {
      const ready = state === 'open' && !!sock;
      let res;
      try { res = await crm.outbox(ready); } catch (e) { return; }
      if (res && res.command === 'relink') {
        // The CRM repeats the command until it is acknowledged: a command already executed is only acknowledged again.
        if (res.commandId && res.commandId === lastCommandId) { await postState({ commandId: res.commandId }); return; }
        lastCommandId = res.commandId ? String(res.commandId) : '';
        await relink(lastCommandId, res.full === true);
        return;
      }
      if (res && res.command === 'update') {
        // Handed out once by the CRM (Settings -> Update now). Without a hook (no supervisor) it is only logged.
        info('update: command received');
        try { if (onUpdate) await onUpdate(); } catch (e) { log.warn && log.warn('update hook failed: ' + short(e && e.message, 150)); }
        return;
      }
      if (!ready) return;
      for (const item of (res && res.items) || []) {
        busyAt = now();
        if (state !== 'open') break;
        await sendItem(item);
      }
    } finally { polling = false; }
  }

  /* ---------- lifecycle ---------- */
  function start() {
    stopped = false;
    connect();
    postState();                       // tells the CRM at once which process is alive (its instance id)
    const loop = async () => { await pollOnce().catch(() => {}); if (!stopped) pollTimer = setTimeout(loop, pollDelay()); };
    pollTimer = setTimeout(loop, 3000);
    beatTimer = setInterval(() => { if (state === 'open') markOnline(); postState(); queue.flush(); }, 60000);
    lastTick = now(); lastActivity = now();
    watchTimer = setInterval(() => { Promise.resolve(watchdogTick()).catch((e) => log.error && log.error('watchdog failed: ' + (e && e.message))); }, watchTickMs);
  }
  // A planned stop hands over everything already received first: Baileys keeps the messages of the first ~20 s after a
  // connect in a buffer (AwaitingInitialSync), and WhatsApp already counts them as delivered. An update that stopped the
  // connector in those seconds lost every message of the night (07.11). Resolves when the handlers are done (at most 5 s).
  async function stop() {
    if (stopped) return;
    drain(sock);
    stopped = true; gen++;
    clearTimeout(pollTimer); clearInterval(beatTimer); clearInterval(watchTimer); clearTimeout(finalTimer);
    await settle(5000);
    try { sock && sock.end && sock.end(undefined); } catch (e) { /* ignore */ }
  }
  const settle = (ms) => Promise.race([Promise.allSettled([...pending]), new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); })]);

  // Baileys drops a message it cannot decrypt because the key for it was «used already or never filled» (it answers WhatsApp
  // with a NACK and emits nothing). That happens to messages that were decrypted once but never reached us (see stop), and
  // WhatsApp delivers them again on every connect. The client must not be lost: the chat goes to the CRM with a placeholder,
  // and the phone is asked to resend the message (its answer arrives as a normal message with the same id and replaces it).
  const missingSeen = new Set();
  let resendBudget = 0, resendWindow = 0;
  // Who sent the messages that could not be decrypted (the error line itself cannot say: keys never reach the log).
  function countDecryptFail(key) {
    readOwn();
    const chat = chatIdOf(key);
    const own = key.fromMe === true || (chat && ((ownPhone && chat.waId === ownPhone) || (ownLid && chat.lidUser === ownLid)));
    decryptFails[own ? 'own' : chat ? 'client' : 'other']++;
  }
  function reportDecryptFails() {
    const n = decryptFails.own + decryptFails.client + decryptFails.other;
    if (!n) return;
    info(`decrypt: ${n} message(s) not decrypted - own phone/devices ${decryptFails.own}, client chats ${decryptFails.client}, groups/other ${decryptFails.other}`);
    decryptFails.own = decryptFails.client = decryptFails.other = 0;
  }

  function onDecryptError(o, msg) {
    if (msg !== 'failed to decrypt message' || !o || !o.key || !o.err) return;
    const why = String(o.err.message || o.err || '');
    try { countDecryptFail(o.key); } catch (e) { /* diagnostics only */ }
    if (!/Key used already or never filled/.test(why)) return;   // other failures come to onUpsert as a CIPHERTEXT stub
    const key = o.key;
    if (key.fromMe === true || !key.id || missingSeen.has(key.id)) return;
    missingSeen.add(key.id);
    if (missingSeen.size > 5000) missingSeen.delete(missingSeen.values().next().value);
    readOwn();
    if (!ownPhone) return;
    const m = withPhone({ key: Object.assign({}, key), messageStubType: STUB_CIPHERTEXT, messageStubParameters: [why], messageTimestamp: Math.floor(now() / 1000) });
    const mapped = mapMessage(m, { ownPhone, ownLid, kind: 'auto' });
    if (!mapped) return;
    const t = now();
    if (t - resendWindow > 60000) { resendWindow = t; resendBudget = 30; }
    const ask = resendBudget > 0 && sock && typeof sock.requestPlaceholderResend === 'function';
    if (ask) resendBudget--;
    info(`in: ${maskId(mapped.event.waId)} NOT DECRYPTED (${short(why, 60)}), dropped by Baileys: placeholder sent${ask ? ', phone asked to resend' : ''}`);
    emit([mapped.event]).catch(() => {});
    if (ask) Promise.resolve().then(() => sock.requestPlaceholderResend(Object.assign({}, key))).catch(() => {});
  }

  return { pollDelay, start, stop, onDecryptError, onBaileysInfo, getSentMessage, connect, pollOnce, relink, heartbeat: postState, watchdogTick, forceReconnect, getState: () => ({ state, ownPhone, ownName }), _lids: lids, _sentIds: sentIds, chatIdOf };
}
