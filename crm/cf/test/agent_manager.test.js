// The AI manager around the answer itself: first message of a product, photos, voice messages, reminders, notices, «Оплата пришла».
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
let MfResponse = null;
try { MfResponse = require('miniflare').Response; } catch (e) { /* skipped then */ }
const { start, skip, almaty, phone, ORIGIN } = require('./harness.js');
const load = (f) => import(pathToFileURL(path.join(__dirname, '../src', f)).href);
const LINK = 'https://pay.example/kaspi', TOKEN = '123456789:' + 'A'.repeat(35), MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const notices = [];
async function telegram(req) {
  const method = new URL(req.url).pathname.split('/').pop();
  if (method === 'sendMessage') notices.push((await req.json()).text);
  return new MfResponse(JSON.stringify({ ok: true, result: method === 'getMe' ? { username: 'bot_test_bot' } : {} }), { headers: { 'Content-Type': 'application/json' } });
}
const FILE = Buffer.from('file of a test').toString('base64');
const FIRST = 'Здравствуйте! Массажёр для шеи, 12 990 ₸. Из какого вы города?';

test('reminder hours, later-words, refusals, the courier day', async () => {
  const f = await load('agent_follow.js'), a = await load('agent.js'), m = await load('agent_media.js');
  const at = (h) => Date.parse('2027-01-02T00:00:00Z') - 5 * HOUR + h * HOUR;
  assert.equal(f.daytime(at(12)), at(12));
  assert.equal(f.daytime(at(3)), at(10));
  assert.equal(f.daytime(at(21)), at(34));
  for (const t of ['После пенсии, 5 числа', 'Пенсиядан кейін аламын, 7сінде', 'через неделю напишите', 'в понедельник', '15 фев зп']) assert.ok(f.namesLater(t), t);
  for (const t of ['беру', 'сколько стоит 2 штуки', 'Астана, Абая 5']) assert.ok(!f.namesLater(t), t);
  for (const t of ['не нужно', 'Нет.', 'керек емес', 'передумала', 'стоп']) assert.ok(f.refused(t), t);
  for (const t of ['да', 'нет вопросов, беру', 'Астана']) assert.ok(!f.refused(t), t);
  assert.match(a.dayLine(at(16.9)), /суббота, 02\.01\.2027.*сегодня до 22:00/);
  assert.match(a.dayLine(at(17)), /завтра с 10:00/);
  assert.ok(m.asksPhoto('скиньте фото') && m.asksPhoto('суретін жіберіңізші') && !m.asksPhoto('фото сертификата есть?'));
});

test('sums: another product’s price is a mistake, honest arithmetic is not', async () => {
  const a = await load('agent.js');
  const list = [{ id: '1', name: 'Крем', price: 0, card: '', prices: [{ qty: 2, price: 9990 }] }, { id: '2', name: 'Капсулы', price: 11990, card: '', prices: [{ qty: 1, price: 11990 }, { qty: 3, price: 23980 }] }];
  const run = (reply, product) => a.applyRules({ reply, action: 'none' }, { pending: '', sent: [], list, facts: { product }, cfg: { payLink: LINK, courierFee: 1500 } }).reason;
  assert.equal(run('Это 11 990 ₸', 'Крем'), 'Сумма не из карточки');
  for (const t of ['Выходит 7 993 ₸ за банку', 'Экономия 11 990 ₸', 'Три по отдельности 35 970 ₸', 'Курс 23 980 ₸']) assert.equal(run(t, 'Капсулы'), '', t);
  assert.equal(run('Отдам за 7 000 ₸', 'Капсулы'), 'Сумма не из карточки');
  for (const t of ['Боюсь, вы мошенники?', 'Это не обман?']) assert.notEqual(a.applyRules({ reply: 'Понимаю вас', action: 'none' }, { pending: t, sent: [], list, facts: {}, cfg: { courierFee: 0 } }).action, 'handoff', t);
  for (const t of ['Үнемдейсіз 2 000 теңгеге дейін', 'Отправляем по предоплате. Получатель вы?', 'Результат гарантировать не могу']) assert.notEqual(run(t, 'Крем'), 'ИИ написал медицинское обещание или гарантию', t);
});

describe('the manager in the CRM', { skip }, () => {
  let h, pid, old;
  const say = (reply, action = 'none', order) => JSON.stringify({ reply, action, reason: '', order });
  const chatOf = (p) => h.one('SELECT * FROM contacts WHERE ext_id = ?', p);
  const drafts = (p) => h.q('SELECT d.* FROM agent_drafts d JOIN contacts c ON c.id = d.contact_id WHERE c.ext_id = ? ORDER BY d.id', p);
  const calls = async () => (await h.T()).calls;
  const settings = (b) => h.admin('PUT', '/api/agent', b);
  const write = async (p, text, msg) => { await h.event(p, text, {}, msg); await h.at(h.now() + 10000); await h.online(); return h.poll(); };
  const alone = () => h.db.prepare("UPDATE contacts SET follow_at = '', remind_on = ''").run();   // no reminders left over from the tests before
  const drain = async () => { const items = []; for (let l = await h.poll(); l.length; l = await h.poll()) for (const i of l) { if (i.type !== 'history') items.push(i); await h.ack(i.id); } return items; };
  before(async () => {
    if (skip) return;
    h = await start({ outboundService: telegram });
    pid = (await h.admin('POST', '/api/products', { name: 'Массажёр', price: 12990 })).data.id;
    old = (await h.admin('POST', '/api/products', { name: 'Отпариватель', price: 9900 })).data.id;
    for (const [id, b] of [[pid, { kind: 'thing', card: 'Разминает шею.', first: FIRST, agentOk: true }], [old, { kind: 'thing', card: 'Отпаривает.', agentOk: true }]]) assert.equal((await h.admin('PATCH', '/api/agent/products/' + id, b)).status, 200);
    await h.admin('PUT', '/api/settings', { payLink: LINK });
    const t = await h.admin('POST', '/api/targets', { productId: pid, code: 'M1', text: 'Здравствуйте! Меня интересует массажёр для шеи' });
    assert.ok([200, 201].includes(t.status), JSON.stringify(t.data));
    await h.admin('POST', '/api/agent/notify', { token: TOKEN });
    await h.admin('POST', '/api/agent/notify', { chat: '-1001', chatName: 'М' });
    await settings({ mode: 'auto', confirm: 'АВТО', scope: 'all' });
  });
  after(async () => { if (h) await h.mf.dispose(); });

  test('files: rights, limits, one recording per topic and language', async () => {
    const photo = { kind: 'photo', productId: pid, data: FILE, mime: 'image/jpeg' };
    assert.equal((await h.manager('POST', '/api/agent/files', photo)).status, 403);
    assert.equal((await h.admin('POST', '/api/agent/files', Object.assign({}, photo, { productId: 'x' }))).status, 400);
    for (let i = 0; i < 4; i++) assert.equal((await h.admin('POST', '/api/agent/files', photo)).status, 201);
    assert.equal((await h.admin('POST', '/api/agent/files', photo)).status, 400);
    const voice = { kind: 'voice', topic: 'post', lang: 'ru', data: FILE, mime: 'audio/ogg', seconds: 30 };
    assert.equal((await h.admin('POST', '/api/agent/files', Object.assign({}, voice, { topic: 'x' }))).status, 400);
    await h.admin('POST', '/api/agent/files', voice);
    await h.admin('POST', '/api/agent/files', voice);
    let files = (await h.admin('GET', '/api/agent')).data.files;
    assert.deepEqual([files.filter((f) => f.kind === 'photo').length, files.filter((f) => f.kind === 'voice').length], [4, 1]);
    for (const f of files.filter((x) => x.kind === 'photo').slice(2)) assert.equal((await h.admin('POST', `/api/agent/files/${f.id}/delete`, {})).status, 200);
    assert.equal((await h.admin('GET', '/api/agent')).data.files.length, 3);
  });

  test('a client from an advertisement gets the product’s own first message without photos and without the model; photos only for those who insist', async () => {
    await h.T({ calls: [], replies: [say('Отправим Казпочтой по предоплате, 3 дня.')] });
    const p = phone(1);
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи');
    const items = await drain();
    assert.deepEqual([items.map((i) => i.type), items[0].text, (await calls()).length], [['text'], FIRST, 0]);
    // the next answer comes from the model; the recording about the post goes with it once
    await write(p, 'Астана');
    assert.deepEqual((await drain()).map((i) => i.type), ['text', 'voice']);
    await write(p, 'а почтой точно?');
    assert.deepEqual((await drain()).map((i) => i.type), ['text']);
    // photos: a promise first, the photos for the second request, even when the model calls a person
    await h.T({ replies: [say('', 'handoff'), say('', 'handoff')] });
    await write(p, 'скиньте фото');
    let got = await drain();
    assert.deepEqual([got.map((i) => i.type), /который вы видели в рекламе/.test(got[0].text)], [['text'], true]);
    await write(p, 'нет, всё-таки пришлите фото');
    got = await drain();
    assert.deepEqual(got.map((i) => i.type), ['text', 'image', 'image']);
  });

  test('an old client who came from a new advertisement is asked about the new product', async () => {
    const p = phone(2);
    await h.T({ calls: [], replies: [say('Слушаю вас')] });
    await write(p, 'Добрый день, есть вопрос по доставке вообще');
    await drain();
    await h.db.prepare("UPDATE contacts SET product_name = 'Отпариватель' WHERE ext_id = ?").bind(p).run();
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи');
    await drain();
    const c = await chatOf(p);
    assert.deepEqual([c.product_name, c.target_code], ['Массажёр', 'M1']);
    assert.match((await calls()).pop().req.messages[0].content, /Интересовался: Массажёр/);
  });

  test('voice: Russian is read and answered, Kazakh goes to a person with the text kept', async () => {
    const p = phone(3);
    await h.db.prepare("INSERT INTO media (id, mime, size, data, created_at) VALUES ('aabbccddeeff001122334455', 'audio/ogg', 4, x'01020304', '2027-01-01')").run();
    const rec = { type: 'voice', mediaRef: 'aabbccddeeff001122334455' };
    await h.T({ calls: [], replies: [say('Доставим в Караганду')], voice: { text: 'Сколько стоит доставка в Караганду?', transcription_info: { language: 'ru' } } });
    await write(p, '', rec);
    assert.match((await calls())[0].req.messages[0].content, /\[голосовое\] Сколько стоит доставка в Караганду/);
    assert.deepEqual((await drain()).map((i) => i.text), ['Доставим в Караганду']);
    const open = (await h.manager('GET', '/api/chats/' + (await chatOf(p)).id)).data;
    assert.equal(open.messages[0].transcript, 'Сколько стоит доставка в Караганду?');
    await h.T({ calls: [], voice: { text: 'Қашан келеді', transcription_info: { language: 'kk' } } });
    await write(p, '', rec);
    assert.deepEqual([(await calls()).length, (await drafts(p)).pop().reason], [0, 'Клиент прислал голосовое или видео']);
    await h.T({ voice: { text: 'А мазь от псориаза есть?', transcription_info: { language: 'ru' } } });
    await write(p, '', rec);
    assert.equal((await drafts(p)).pop().reason, 'Клиент пишет про мазь или Псодерм: отвечает менеджер');
    await h.T({ voice: null });
    await drain();
  });

  test('Kaspi Red: the number first, then the manager gets a notice with the sum', async () => {
    notices.length = 0;
    const p = phone(4), order = { product: 'Массажёр', qty: 1, name: 'Айгуль Тестова', city: 'Астана', address: 'ул. Тестовая, 1', payment: 'red' };
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи');
    await drain();
    await h.T({ replies: [say('Отлично!', 'pay', order), say('Принято', 'none', order)] });
    await write(p, 'верно, через Kaspi Red');
    assert.match((await drain())[0].text, /ваш номер Kaspi.*этот или другой/);
    assert.equal(notices.length, 0);
    await write(p, 'этот');
    assert.match((await drain())[0].text, /выставит счёт на 12 990 ₸/);
    assert.equal(notices.length, 1);
    assert.match(notices[0], /выставьте клиенту счёт[\s\S]*Товар: Массажёр, 1 шт\., 12 990 ₸[\s\S]*Оплата: Kaspi Red/);
    assert.ok(!notices[0].includes(p));
    const open = (await h.manager('GET', '/api/chats/' + (await chatOf(p)).id)).data;
    assert.equal(open.pay.sum, 12990, 'the button «Оплата пришла» is there');
    await h.T({ replies: [say('Спасибо')] });
    await write(p, 'оплатила');
    assert.match((await drain())[0].text, /проверим оплату/);
    assert.match(notices[1], /Клиент прислал чек|оплат/i);
  });

  test('reminders: 30 min, 4 h, a day, three days, then silence; not at night, not after a refusal', async () => {
    await alone();
    await h.at(almaty(12) + DAY);
    const p = phone(5);
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи');
    await drain();
    await h.T({ calls: [], replies: [say('Подскажите, из какого вы города?')] });
    const sent = [];
    const pass = async (ms) => { await h.at(h.now() + ms); await h.cron(); sent.push((await drain()).length); };
    await pass(20 * MIN); await pass(15 * MIN);
    assert.deepEqual(sent, [0, 1], 'nothing before 30 minutes');
    assert.match((await calls())[0].req.messages[0].content, /клиент молчит уже 30 минут/);
    await pass(3 * HOUR); await pass(61 * MIN);
    await pass(20 * HOUR); await pass(5 * HOUR);
    await pass(3 * DAY + HOUR); await pass(5 * DAY);
    assert.deepEqual(sent.slice(2), [0, 1, 0, 1, 1, 0]);
    assert.equal((await drafts(p)).filter((d) => d.kind === 'follow').length, 4);
    assert.equal((await chatOf(p)).follow_at, '');
    // the client refused: no reminders
    const r = phone(6);
    await h.at(almaty(12) + 20 * DAY);
    await write(r, 'Здравствуйте! Меня интересует массажёр для шеи'); await drain();
    await h.T({ replies: [say('Хорошо, спасибо!')] });
    await write(r, 'нет, не нужно'); await drain();
    await h.at(h.now() + 40 * MIN); await h.cron();
    assert.deepEqual([(await drain()).length, (await chatOf(r)).follow_at], [0, '']);
    // late evening: the reminder waits for 10:00
    const e = phone(7);
    await h.at(almaty(20, 45) + 20 * DAY);
    await write(e, 'Здравствуйте! Меня интересует массажёр для шеи'); await drain();
    await h.at(h.now() + 40 * MIN); await h.cron();
    assert.equal((await drain()).length, 0);
    await h.at(almaty(10, 1) + 21 * DAY); await h.cron(); await h.cron();
    assert.equal((await drain()).length, 1);
  });

  test('the day the client named: one reminder on that day at 11:00', async () => {
    await alone();
    await h.at(almaty(12) + 24 * DAY);
    const p = phone(8), day = new Date(h.now() + 5 * HOUR + 3 * DAY).toISOString().slice(0, 10);
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи'); await drain();
    await h.T({ calls: [], replies: [JSON.stringify({ remind_on: day }), say('Хорошо, напомню.')] });
    await write(p, 'после пенсии, через три дня'); await drain();
    assert.equal((await chatOf(p)).remind_on, day);
    await h.T({ replies: [say('Вы просили напомнить. Оформляем?')] });
    await h.at(h.now() + 5 * HOUR); await h.cron();
    assert.equal((await drain()).length, 0, 'no ordinary reminders before the day');
    await h.at(almaty(11, 5) + 27 * DAY); await h.cron();
    assert.deepEqual((await drain()).map((i) => i.text), ['Вы просили напомнить. Оформляем?']);
    assert.equal((await chatOf(p)).remind_on, '');
  });

  test('the named day is kept and the reminder goes out even when the model fails and reminders are off; a refusal cancels it', async () => {
    await alone();
    await settings({ followups: false });
    const t0 = Date.parse((await h.one("SELECT MAX(ts) AS t FROM messages")).t);
    await h.at(Math.floor((t0 + 5 * HOUR) / DAY) * DAY - 5 * HOUR + DAY + 12 * HOUR);
    const now = new Date(h.now() + 5 * HOUR), target = new Date(now.getTime() + 2 * DAY);
    const p = phone(13), q = phone(14);
    await h.T({ error: 'model is down', replies: [] });
    for (const x of [p, q]) { await write(x, `Возьму ${target.getUTCDate()} числа, после пенсии`); await drain(); }
    assert.equal((await chatOf(p)).remind_on, target.toISOString().slice(0, 10));
    await h.T({ error: '', replies: [say('Поняла вас, всего доброго!')] });
    await write(q, 'нет, не нужно'); await drain();
    await h.T({ error: 'model is down' });
    await h.at(Date.parse(target.toISOString().slice(0, 10) + 'T06:05:00Z')); await h.cron();
    const got = await drain();
    assert.equal(got.length, 1);
    assert.match(got[0].text, /просили напомнить сегодня/);
    await h.T({ error: '' });
    await settings({ followups: true });
  });

  test('draft mode: a reminder is only a suggestion; switched off: nothing', async () => {
    await settings({ mode: 'draft' });
    await alone();
    await h.at(almaty(12) + 28 * DAY);
    const p = phone(9);
    await h.T({ replies: [say('Ещё думаете?')] });
    await write(p, 'Здравствуйте! Меня интересует массажёр для шеи');
    assert.equal((await drain()).length, 0);
    const id = (await chatOf(p)).id;
    let d = (await h.manager('GET', '/api/chats/' + id)).data.draft;
    assert.deepEqual([d.kind, d.files.length], ['reply', 0]);
    await h.manager('POST', `/api/agent/drafts/${d.id}/send`, {});
    assert.deepEqual((await drain()).map((i) => i.type), ['text']);
    await settings({ followups: false });
    await h.at(h.now() + 40 * MIN); await h.cron();
    assert.equal((await h.manager('GET', '/api/chats/' + id)).data.draft, null);
    await settings({ followups: true });
    await h.cron();
    assert.equal((await drain()).length, 0);
    d = (await h.manager('GET', '/api/chats/' + id)).data.draft;
    assert.deepEqual([d.kind, d.text], ['follow', 'Ещё думаете?']);
    // the day the client named, in this mode: a notice, a person presses «Отправить»
    notices.length = 0;
    await h.db.prepare('UPDATE contacts SET remind_on = ?, follow_at = ? WHERE id = ?').bind(new Date(h.now() + 5 * HOUR).toISOString().slice(0, 10), new Date(h.now() - 1000).toISOString(), id).run();
    await h.T({ replies: [say('Вы просили напомнить')] });
    await h.cron();
    assert.match(notices.join(), /Клиент просил напомнить сегодня/);
  });

  test('«Оплата пришла»: an order, the status, the thank-you, no reminders after it', async () => {
    const p = phone(10), order = { product: 'Массажёр', qty: 2, name: 'Айгуль Тестова', city: 'Астана', address: 'ул. Тестовая, 1' };
    await h.T({ replies: [say('Отлично!', 'pay', order)] });
    await write(p, 'Беру два массажёра, Айгуль Тестова, Астана, ул. Тестовая, 1, отправляйте почтой, я согласна на предоплату, всё верно, жду от вас ссылку на оплату прямо сейчас, спасибо большое вам');
    const id = (await chatOf(p)).id;
    const first = await h.manager('GET', '/api/chats/' + id);
    assert.equal(first.status, 200, JSON.stringify(first.data));
    let open = first.data;
    assert.equal(open.pay, null, 'nothing was asked from the client yet');
    assert.equal((await h.manager('POST', `/api/chats/${id}/agent-paid`, {})).status, 409);
    await h.manager('POST', `/api/agent/drafts/${open.draft.id}/send`, {}); await drain();
    open = (await h.manager('GET', '/api/chats/' + id)).data;
    assert.deepEqual(open.pay, { sum: 25980, product: 'Массажёр', qty: 2, orderId: null });
    const r = await h.manager('POST', `/api/chats/${id}/agent-paid`, {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const o = await h.one('SELECT * FROM orders WHERE id = ?', r.data.orderId);
    assert.deepEqual([o.status, o.sum, o.qty, o.product_name, o.traffic, o.num], ['paid', 25980, 2, 'Массажёр', 'organic', r.data.num]);
    assert.match((await drain())[0].text, /^Спасибо за оплату! Заказ принят ✅[\s\S]*Квитанция с трек-номером[\s\S]*2-5 рабочих дней/);
    assert.equal((await h.manager('GET', '/api/chats/' + id)).data.pay, null);
    assert.equal((await h.manager('POST', `/api/chats/${id}/agent-paid`, {})).status, 409, 'never twice');
    assert.equal((await chatOf(p)).follow_at, '');
  });

  test('paid before the address: the thank-you asks for it, the answer goes into the order, a reminder if the client is silent', async () => {
    const p = phone(14), order = { product: 'Массажёр', qty: 1, name: '', city: 'Астана', address: '' };
    await h.T({ replies: [say('Отлично!', 'pay', order)] });
    await write(p, 'Беру один массажёр, я из Астаны, отправляйте почтой, на предоплату согласна, жду от вас ссылку на оплату прямо сейчас, пожалуйста, только скорее, хочу успеть к празднику');
    const id = (await chatOf(p)).id;
    const d = (await h.manager('GET', '/api/chats/' + id)).data.draft;
    assert.match(d.text, /К оплате:[\s\S]*После оплаты пришлите сюда чек и напишите:/);
    await h.manager('POST', `/api/agent/drafts/${d.id}/send`, {}); await drain();
    const r = await h.manager('POST', `/api/chats/${id}/agent-paid`, {});
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.match((await drain())[0].text, /Заказ принят ✅[\s\S]*Чтобы отправить заказ, напишите/);
    assert.notEqual((await chatOf(p)).follow_at, '', 'a reminder is planned');
    await h.T({ replies: [say('Спасибо, записала 🌿', 'none', { address: 'Абая 5-12', name: 'Сериков Ерлан' })] });
    await write(p, 'Сериков Ерлан, Абая 5-12');
    const o = await h.one('SELECT name, address, status FROM orders WHERE id = ?', r.data.orderId);
    assert.deepEqual([o.name, o.address, o.status], ['Сериков Ерлан', 'Абая 5-12', 'paid']);
  });

  test('no money on the Cloudflare balance: an understandable reason and one notice', async () => {
    notices.length = 0;
    await h.T({ error: '402: insufficient credits' });
    for (const n of [11, 12]) { await write(phone(n), 'подскажите, сколько стоит доставка до Павлодара и какие сроки'); await h.at(h.now() + 61000); await h.online(); await h.poll(); }
    assert.match((await drafts(phone(11))).pop().reason, /баланс AI Gateway/);
    assert.equal(notices.length, 1);
    await h.T({ error: '' });
  });
});
