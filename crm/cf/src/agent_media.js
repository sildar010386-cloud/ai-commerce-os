// What the AI manager hears and shows: clients' voice messages as text, product photos and recordings of the owner.
// The files live in the media table; agent_files says what they are for.

let H = null;
export function setup(helpers) { H = helpers; }

/* ---------- voice messages as text ---------- */
const ASR_MODEL = '@cf/openai/whisper-large-v3-turbo';   // Workers AI, free daily quota
const MAX_VOICE_BYTES = 1600000;
const KAZAKH = /[әғқңөұүһі]/i;
export const langOf = (text) => (KAZAKH.test(String(text || '')) ? 'kk' : 'ru');

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
// Fills transcript / transcript_lang of the voice messages the client sent last. Never throws: a recording that cannot be read stays without text.
export async function transcribe(env, msgs) {
  let i = msgs.length;
  while (i > 0 && msgs[i - 1].direction === 'in') i--;
  for (const m of msgs.slice(i).filter((x) => x.type === 'voice' && !x.transcript_lang).slice(-4)) {
    let text = '', lang = 'none';
    try {
      const f = m.media_ref && env.AI ? await env.DB.prepare('SELECT size, data FROM media WHERE id = ?').bind(m.media_ref).first() : null;
      if (!f) continue;                                   // the file has not come yet: may be asked for again
      if (f.size <= MAX_VOICE_BYTES) {
        const r = await env.AI.run(ASR_MODEL, { audio: toBase64(new Uint8Array(f.data)), vad_filter: true });
        text = String((r && r.text) || '').replace(/\s+/g, ' ').trim().slice(0, 1500);
        if (text) lang = KAZAKH.test(text) ? 'kk' : String((r.transcription_info && r.transcription_info.language) || 'ru').slice(0, 5);
      }
    } catch (e) { console.error('voice to text failed'); continue; }
    m.transcript = text; m.transcript_lang = lang;
    await env.DB.prepare('UPDATE messages SET transcript = ?, transcript_lang = ? WHERE id = ?').bind(text, lang, m.id).run();
  }
}
// Kazakh recordings come out too distorted (2 of 8 were understood in the test of 2027-01-02): a person listens to them.
export const voiceReadable = (m) => m.type === 'voice' && !!m.transcript && m.transcript_lang === 'ru' && m.transcript.length > 2;

/* ---------- photos and recordings to send ---------- */
export const TOPICS = ['trust', 'post', 'courier'];
const MAX_PHOTOS = 4;
const META = 'id, kind, product_id, topic, lang, label, mime, size, seconds, waveform, media_ref';
const TOPIC_LABEL = { trust: 'Не мошенники', post: 'Казпочта', courier: 'Курьер' };
const out = (f) => ({ id: f.id, kind: f.kind, productId: f.product_id, topic: f.topic, lang: f.lang, label: f.label, mime: f.mime, seconds: f.seconds });
export async function all(env) {
  const { results } = await env.DB.prepare(`SELECT ${META} FROM agent_files ORDER BY id`).all();
  return results || [];
}
export const view = async (env) => (await all(env)).map(out);
export async function brief(env, ids) {
  if (!ids.length) return [];
  const files = await all(env);
  return ids.map((id) => files.find((f) => f.id === id)).filter(Boolean).map((f) => ({ id: f.id, kind: f.kind, label: f.label }));
}

const ASKS_PHOTO = /(?:фот(?:о|к)|картинк|как (?:он |она |это )?выгляд|сурет)/i;
const NOT_PRODUCT = /отзыв|сертификат|документ|чек|паспорт|пікір/i;
const FEAR = /мошен|обман|развод|кида(?:л|ют|ете)|боюсь|страшно|довер|алдай|алаяқ|сенбей|сенім|қорқ/i;
export const asksPhoto = (text) => ASKS_PHOTO.test(text) && !NOT_PRODUCT.test(text);
// A recording goes out once per chat, in the language of the answer, next to the text that speaks about the same thing.
export function pickVoice(files, { pending, reply, sentIds }) {
  const low = String(reply || '').toLowerCase();
  const topic = FEAR.test(pending) ? 'trust' : /казпочт|қазпошта/.test(low) && /предоплат|после оплаты|алдын ала|төле/.test(low) ? 'post' : /курьер/.test(low) && /алмат/.test(low) ? 'courier' : '';
  const f = topic && files.find((x) => x.kind === 'voice' && x.topic === topic && x.lang === langOf(reply));
  return f && !sentIds.has(f.id) ? [f.id] : [];
}
export const photosOf = (files, productId) => files.filter((f) => f.kind === 'photo' && f.product_id === productId).slice(0, MAX_PHOTOS).map((f) => f.id);
export async function sentIds(env, contactId) {
  const { results } = await env.DB.prepare("SELECT files_json FROM agent_drafts WHERE contact_id = ? AND status IN ('sent', 'edited', 'auto') AND files_json != '[]'").bind(contactId).all();
  const ids = new Set();
  for (const r of results || []) { try { JSON.parse(r.files_json).forEach((x) => ids.add(x)); } catch (e) { /* skipped */ } }
  return ids;
}
// After the text has gone: the files one by one. A phone that is not connected to the CRM cannot send files, the text stays.
export async function sendFiles(env, user, contactId, ids, byBot) {
  const files = ids.length ? await all(env) : [];
  for (const id of ids) {
    const f = files.find((x) => x.id === id);
    if (f) await H.queueFile(env, user, contactId, { type: f.kind === 'voice' ? 'voice' : 'image', mediaRef: f.media_ref, mime: f.mime, seconds: f.seconds, waveform: f.waveform }, byBot);
  }
}

// Admin: POST /api/agent/files, POST /api/agent/files/:id/delete, GET /api/agent/files/:id
export async function api(req, env, url, user) {
  const m = url.pathname.match(/^\/api\/agent\/files(?:\/(\d+)(\/delete)?)?$/);
  if (!m) return null;
  if (!m[1] && req.method === 'POST') {
    const b = await H.readJson(req);
    const kind = b.kind === 'voice' ? 'voice' : b.kind === 'photo' ? 'photo' : H.fail(400, 'Нужны фото или запись');
    const files = await all(env);
    let product = null;
    if (kind === 'photo') {
      product = await env.DB.prepare('SELECT id, name FROM products WHERE id = ?').bind(String(b.productId || '')).first();
      if (!product) H.fail(400, 'Товар не найден');
      if (files.filter((f) => f.kind === 'photo' && f.product_id === product.id).length >= MAX_PHOTOS) H.fail(400, `Не больше ${MAX_PHOTOS} фото на товар`);
    } else if (!TOPICS.includes(b.topic) || !['ru', 'kk'].includes(b.lang)) H.fail(400, 'Выберите тему и язык записи');
    const f = H.decodeFile(b, kind === 'voice' ? 'voice' : 'image');
    const wave = kind === 'voice' ? H.voiceWave(b) : { seconds: 0, waveform: '' };
    const ref = await H.storeMedia(env, f.mime, f.bytes);
    const label = kind === 'photo' ? product.name : TOPIC_LABEL[b.topic] + (b.lang === 'kk' ? ', казахский' : ', русский');
    const stmts = [];
    if (kind === 'voice') stmts.push(env.DB.prepare("DELETE FROM agent_files WHERE kind = 'voice' AND topic = ? AND lang = ?").bind(b.topic, b.lang));
    stmts.push(env.DB.prepare('INSERT INTO agent_files (kind, product_id, topic, lang, label, mime, size, seconds, waveform, media_ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(kind, product ? product.id : '', kind === 'voice' ? b.topic : '', kind === 'voice' ? b.lang : '', label, f.mime.split(';')[0], f.bytes.length, wave.seconds, wave.waveform, ref, new Date().toISOString()));
    const r = await env.DB.batch(stmts);
    await H.auditStmt(env, user.email, 'agent-file', null, null, kind).run();
    return H.json({ ok: true, id: r[r.length - 1].meta.last_row_id }, 201);
  }
  const f = m[1] ? await env.DB.prepare(`SELECT ${META} FROM agent_files WHERE id = ?`).bind(Number(m[1])).first() : null;
  if (!f) H.fail(404, 'Файл не найден');
  if (m[2] && req.method === 'POST') {
    await env.DB.prepare('DELETE FROM agent_files WHERE id = ?').bind(f.id).run();
    await H.auditStmt(env, user.email, 'agent-file-del', null, null, f.kind).run();
    return H.json({ ok: true });
  }
  if (!m[2] && req.method === 'GET') {
    const d = await env.DB.prepare('SELECT data FROM media WHERE id = ?').bind(f.media_ref).first();
    if (!d) H.fail(404, 'Файл не найден');
    return new Response(new Uint8Array(d.data), { headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
  }
  return H.fail(405, 'Метод не поддерживается');
}
