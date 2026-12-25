// Telegram notices for the managers (the bot «Диана», owner 2026-12-25). The token is typed by the admin on the page «ИИ-менеджер»,
// is stored in settings and never leaves the Worker: no route, log or error text contains it.
const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,60}$/, CHAT_RE = /^(-?\d{4,16}|@[A-Za-z0-9_]{4,40})$/;
const KEYS = ['tg_token', 'tg_bot', 'tg_chat', 'tg_chat_name', 'tg_error', 'tg_origin'];

let H = null;
export function setup(helpers) { H = helpers; }
const put = (env, k, v) => env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v);
async function read(env) {
  const { results } = await env.DB.prepare(`SELECT key, value FROM settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).bind(...KEYS).all();
  return Object.assign(Object.fromEntries(KEYS.map((k) => [k, ''])), Object.fromEntries((results || []).map((r) => [r.key, r.value])));
}
const WHY = {
  401: 'Telegram не узнал токен: скопируйте его ещё раз', 403: 'Бот не может писать в эту группу: добавьте его туда',
  400: 'Telegram не нашёл эту группу или чат', 409: 'Этого бота сейчас использует другая программа: впишите номер группы вручную'
};
async function call(token, method, body) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(10000)
    });
    const d = await r.json().catch(() => ({}));
    if (d.ok) return { ok: true, result: d.result };
    return { ok: false, error: WHY[r.status] || `Telegram ответил ошибкой ${r.status}` };
  } catch (e) { return { ok: false, error: 'Telegram не отвечает' }; }
}

// Never throws; the last error is shown on the page.
export async function send(env, text) {
  try {
    const s = await read(env);
    if (!s.tg_token || !s.tg_chat) return false;
    const r = await call(s.tg_token, 'sendMessage', { chat_id: s.tg_chat, text: String(text).slice(0, 3500), disable_web_page_preview: true });
    const err = r.ok ? '' : r.error;
    if (err !== s.tg_error) await put(env, 'tg_error', err).run();
    return r.ok;
  } catch (e) { console.error('telegram notice failed'); return false; }
}
export const origin = async (env) => (await read(env)).tg_origin;
export async function view(env) {
  const s = await read(env);
  return { bot: s.tg_token ? s.tg_bot : '', chat: s.tg_chat, chatName: s.tg_chat_name, ready: !!(s.tg_token && s.tg_chat), error: s.tg_error };
}

// Admin routes /api/agent/notify, /find, /test (the caller has checked the rights).
export async function api(req, env, url, user) {
  const what = url.pathname.slice('/api/agent/notify'.length);
  const b = await H.readJson(req);
  const s = await read(env);
  if (what === '') {
    const stmts = [put(env, 'tg_origin', url.origin), put(env, 'tg_error', '')];
    if (b.token !== undefined) {
      const token = String(b.token).trim();
      if (token && !TOKEN_RE.test(token)) H.fail(400, 'Это не похоже на токен бота. Он выглядит так: 123456789:AAE…');
      let bot = '';
      if (token) {
        const me = await call(token, 'getMe');
        if (!me.ok) H.fail(400, me.error);
        bot = '@' + String(me.result.username || '');
      }
      stmts.push(put(env, 'tg_token', token), put(env, 'tg_bot', bot));
      if (!token || (s.tg_bot && s.tg_bot !== bot)) stmts.push(put(env, 'tg_chat', ''), put(env, 'tg_chat_name', ''));
    }
    if (b.chat !== undefined) {
      const chat = String(b.chat).trim();
      if (chat && !CHAT_RE.test(chat)) H.fail(400, 'Номер группы состоит из цифр, обычно с минусом впереди');
      stmts.push(put(env, 'tg_chat', chat), put(env, 'tg_chat_name', H.str(b.chatName, 100, 'Название')));
    }
    stmts.push(H.auditStmt(env, user.email, 'agent-notify', null, null, ['token', 'chat'].filter((k) => k in b).join(',')));
    await env.DB.batch(stmts);
    return H.json({ ok: true, notify: await view(env) });
  }
  if (!s.tg_token) H.fail(409, 'Сначала сохраните токен бота');
  if (what === '/find') {
    const r = await call(s.tg_token, 'getUpdates', { limit: 100, timeout: 0 });
    if (!r.ok) H.fail(409, r.error);
    const chats = new Map();
    for (const u of r.result || []) {
      const c = (u.message || u.channel_post || u.my_chat_member || {}).chat;
      if (c) chats.set(String(c.id), String(c.title || c.first_name || c.username || c.id));
    }
    return H.json({ chats: [...chats].map(([id, name]) => ({ id, name })) });
  }
  if (what === '/test') {
    if (!s.tg_chat) H.fail(409, 'Сначала выберите группу или чат');
    if (!(await send(env, '✅ Проверка: сюда CRM будет присылать оповещения, когда клиенту нужен менеджер.'))) H.fail(502, (await view(env)).error || 'Не отправилось');
    return H.json({ ok: true });
  }
  return H.fail(404, 'Не найдено');
}
