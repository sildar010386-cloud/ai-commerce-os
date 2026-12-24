// «Клиентская база»: import, sending limits, «СТОП», safety stops, blocked goods. Run: node --test test/*.test.js
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');
const { start, skip, almaty, phone } = require('./harness.js');
const files = require('../public/clients.js');

const load = (f) => import(pathToFileURL(path.join(__dirname, '../src', f)).href);
const STOP_LINE = 'Если писать вам больше не нужно, ответьте СТОП.';

test('phone numbers, «СТОП» phrases and the greeting without a name', async () => {
  const c = await load('clients.js');
  assert.equal(c.normPhone('8 (701) 111-22-33'), '77011112233');
  assert.equal(c.normPhone('+7 701 111 22 33'), '77011112233');
  assert.equal(c.normPhone('701 111 22 33'), '77011112233');
  assert.equal(c.normPhone('7.7011E+10'), '');
  assert.equal(c.normPhone('87011112233, 87011112244'), '');
  assert.equal(c.normPhone('12345'), '');
  assert.equal(c.normPhone('870111122334'), '', 'a digit too many');
  for (const s of ['стоп', 'СТОП!', 'Stop', 'Не пишите мне', 'пожалуйста не пишите', 'Больше не пишите пожалуйста', 'отпишите', 'удалите мой номер',
    'тоқта', 'Тоқтатыңыз'.slice(0, 6), 'жазбаңыз', 'Жазбаңыздар өтінемін', 'керек емес', 'рахмет, керек емес', 'не нужно', 'Не нужно, спасибо']) assert.ok(c.isStop(s), s);
  for (const s of ['не нужно пока, напишите позже', 'а стоп-кран есть?', 'не нужно ли предоплату?', 'тоқтай тұрыңыз', 'сколько стоит', '']) assert.ok(!c.isStop(s), s);
  assert.equal(c.renderText('Здравствуйте, {имя}!', '', ''), 'Здравствуйте!\n\n' + STOP_LINE);
  assert.equal(c.renderText('{имя}, добрый день', '💕', ''), 'Добрый день\n\n' + STOP_LINE);
  assert.equal(c.renderText('Здравствуйте, {имя}! Вы спрашивали про {товар}.', 'Айгуль', 'отпариватель'), 'Здравствуйте, Айгуль! Вы спрашивали про отпариватель.\n\n' + STOP_LINE);
  assert.ok(!/дерм/i.test(c.renderText('Про {товар}', 'А', 'мазь Псодэрм')));
  assert.equal(c.renderText('Привет\n' + STOP_LINE, '', '').split(STOP_LINE).length, 2);
});

test('blocked goods: spellings, drug ingredients, composition gate', async () => {
  const a = await load('agent.js');
  for (const s of ['Псодерм', 'псодэрм', 'Псодермды қалай', 'псо-дерм', 'псoдерм' /* latin o */, 'PSODERM', 'клобетазол', 'Clobetasol 0,05%', 'фито-таблетки', 'чудо мазь', 'турецкая мазь', 'түрік майы']) {
    assert.ok(a.isBlockedProduct(s), s);
  }
  for (const s of ['бетаметазона дипропионат', 'Dexamethasone', 'преднизолон', 'гидрокортизоновая', 'мометазон', 'триамцинолон', 'синафлан', 'флуметазон', 'сибутрамин', 'sildenafil', 'тадалафил', 'третиноин', 'isotretinoin', 'метотрексат', 'левомицетин', 'chloramphenicol', 'гентамицин', 'эритромицин', 'клиндамицин', 'тетрациклиновая', 'кетоконазол', 'клотримазол', 'terbinafine', 'диклофенак', 'ketoprofen', 'нимесулид']) {
    assert.match(a.blockedReason(s), /^В составе лекарственное вещество: /, s);
  }
  for (const s of ['отпариватель', 'крем для рук', 'развлечение', 'увлажняющий крем', 'шторы']) assert.ok(!a.isBlockedProduct(s), s);
  assert.ok(a.medicalClaim('мазь вылечит за неделю'));
  assert.ok(a.medicalClaim('от псориаза'));
  assert.ok(!a.medicalClaim('косметика не лечит, а увлажняет'));
  assert.ok(!a.medicalClaim('полезное увлечение'));
  assert.equal(a.productGate({ name: 'Отпариватель', agent_card: 'Гладит. Гарантия 1 год', agent_kind: 'thing', agent_composition: '' }), '');
  assert.match(a.productGate({ name: 'Крем', agent_card: '', agent_kind: 'cosmetic', agent_composition: '' }), /состав/i);
  assert.equal(a.productGate({ name: 'Крем', agent_card: 'Увлажняет', agent_kind: 'cosmetic', agent_composition: 'вода, глицерин' }), '');
  assert.match(a.productGate({ name: 'Крем', agent_card: '', agent_kind: 'cosmetic', agent_composition: 'бетаметазон' }), /бетаметазон/);
});

test('file readers: pasted table, vCard 2.1 and 4.0, Google Contacts, XLSX', async () => {
  const t = files.parseDelimited('Имя\tТелефон\tТовар\tСтатус\nАйгуль\t8 701 111 22 33\tотпариватель\tкупил\n"x"\t87011112244\t\tне купил');
  const map = files.detectColumns(t);
  assert.deepEqual(map, { header: true, cols: ['name', 'phone', 'product', 'bought'] });
  const rows = files.tableRows(t, map, 'column');
  assert.deepEqual([rows[0].bought, rows[1].bought, rows[0].phone], [true, false, '8 701 111 22 33']);
  assert.deepEqual(files.detectColumns(files.parseDelimited('87011112233;Марат\n87011112244;Ерлан')).cols, ['phone', 'name']);
  const vcf = 'BEGIN:VCARD\r\nVERSION:2.1\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=D0=90=D0=B9=D0=B3=D1=83=\r\n=D0=BB=D1=8C\r\nTEL;CELL:+7 701 111-22-33\r\nTEL;HOME:8 727 222 33 44\r\nEND:VCARD\r\n' +
    'BEGIN:VCARD\nVERSION:4.0\nFN:Ерл\n ан\nitem1.TEL;VALUE=uri:tel:+77011112244\nEND:VCARD\n';
  assert.deepEqual(files.parseVcf(vcf), [{ name: 'Айгуль', phones: ['+7 701 111-22-33', '8 727 222 33 44'] }, { name: 'Ерлан', phones: ['+77011112244'] }]);
  const g = files.parseDelimited('First Name,Last Name,Phone 1 - Value,Phone 2 - Value\nАй,Гуль,"+77011112233 ::: 87011112244",+79001112233');
  assert.ok(files.isGoogleContacts(g));
  assert.deepEqual(files.googleRows(g).map((r) => r.phone), ['+77011112233', '87011112244', '+79001112233']);
  assert.equal(files.googleRows(g)[0].name, 'Ай Гуль');
  // a small XLSX made by hand (stored, not compressed)
  const xlsx = zip({
    'xl/sharedStrings.xml': '<sst><si><t>Телефон</t></si><si><t>Имя</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>7.7011112233E10</v></c><c r="B2" t="inlineStr"><is><t>Ан &amp; К</t></is></c></row></sheetData></worksheet>'
  });
  assert.deepEqual(await files.readXlsx(xlsx), [['Телефон', 'Имя'], ['77011112233', 'Ан & К']]);
});
function zip(entries) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of Object.entries(entries)) {
    const n = Buffer.from(name), d = Buffer.from(text);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(d.length, 18); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(entries).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  const all = Buffer.concat([...parts, cd, e]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

describe('import and list', { skip }, () => {
  let h;
  before(async () => { if (!skip) h = await start(); });
  after(async () => { if (h) await h.mf.dispose(); });

  test('rows merge into the same phone, nothing is cleared, bought only goes up, opt-out stays; repeat changes nothing', async () => {
    const rows = [{ phone: '8 701 222 00 01', name: 'Айгуль', product: 'отпариватель' }, { phone: '+77012220001', city: 'Астана', bought: true, date: '05.03.2026' }, { phone: 'abc' }, { phone: '87012220002' }];
    let r = await h.admin('POST', '/api/base/import', { rows });
    assert.deepEqual([r.data.added, r.data.updated, r.data.bad, r.data.duplicates], [2, 0, 1, 1]);
    let c = await h.one("SELECT * FROM base_clients WHERE phone = '77012220001'");
    assert.deepEqual([c.name, c.city, c.bought, c.last_order_at, c.product], ['Айгуль', 'Астана', 1, '2026-03-05', 'отпариватель']);
    r = await h.admin('PATCH', '/api/base/' + c.id, { optOut: true });
    assert.equal(r.status, 200);
    r = await h.admin('POST', '/api/base/import', { rows: [{ phone: '87012220001', name: '', city: 'Другой', bought: false }] });
    assert.deepEqual([r.data.added, r.data.updated, r.data.duplicates], [0, 0, 1]);
    c = await h.one("SELECT * FROM base_clients WHERE phone = '77012220001'");
    assert.deepEqual([c.name, c.city, c.bought, c.opt_out], ['Айгуль', 'Астана', 1, 1]);
    assert.equal((await h.admin('POST', '/api/base/import', { rows: Array(201).fill({ phone: '1' }) })).status, 413);
  });

  test('import: the chosen phone is stored, a wrong one is refused', async () => {
    const num = await h.one('SELECT id FROM wa_numbers ORDER BY id LIMIT 1');
    let r = await h.admin('POST', '/api/base/import', { numberId: num.id, rows: [{ phone: '87012229901' }] });
    assert.equal(r.data.added, 1);
    assert.equal((await h.one("SELECT number_id FROM base_clients WHERE phone = '77012229901'")).number_id, num.id);
    r = await h.admin('POST', '/api/base/import', { numberId: 999, rows: [{ phone: '87012229902' }] });
    assert.equal(r.status, 400);
    await h.db.prepare("DELETE FROM base_clients WHERE phone = '77012229901'").run();
  });

  test('phone book: foreign and city numbers are skipped, contacts wait until matched or marked', async () => {
    await h.event('77012220011', 'Сколько стоит?');
    assert.equal((await h.admin('POST', '/api/orders', { phone: '8 701 222 00 12', name: 'Заказчик' })).status, 201);
    const rows = [{ phone: '87012220010', name: 'Мама' }, { phone: '87012220011', name: 'Из чата' }, { phone: '87012220012', name: 'С заказом' },
      { phone: '+79001112233' }, { phone: '8 727 222 33 44' }, { phone: '+998901234567' }];
    let r = await h.admin('POST', '/api/base/import', { source: 'phonebook', rows });
    assert.deepEqual([r.data.added, r.data.skipped], [3, 3]);
    const flag = async (p) => (await h.one('SELECT is_client, source FROM base_clients WHERE phone = ?', p)).is_client;
    assert.deepEqual([await flag('77012220010'), await flag('77012220011'), await flag('77012220012')], [0, 1, 1]);
    r = await h.admin('POST', '/api/base/import', { source: 'phonebook', russia: true, rows: [{ phone: '+79001112233' }] });
    assert.equal(r.data.added, 1);
    // a sheet row with the same phone makes it a client and its name wins
    await h.admin('POST', '/api/base/import', { rows: [{ phone: '87012220010', name: 'Сауле' }] });
    const c = await h.one("SELECT * FROM base_clients WHERE phone = '77012220010'");
    assert.deepEqual([c.is_client, c.name, c.source], [1, 'Сауле', 'import']);
    const ru = await h.one("SELECT id FROM base_clients WHERE phone = '79001112233'");
    r = await h.admin('POST', '/api/base/mark', { ids: [ru.id], client: false });
    assert.equal(r.data.changed, 1);
    assert.equal(await flag('79001112233'), -1);
    r = await h.admin('POST', '/api/base/mark', { all: { q: '79001112233' }, client: true });
    assert.equal(await flag('79001112233'), 1);
    assert.equal((await h.admin('POST', '/api/base/mark', { all: {}, client: true })).status, 400);
  });

  test('from chats and orders, filters, search; managers see but cannot import or delete', async () => {
    await h.event('77012220020', 'Здравствуйте');
    await h.admin('POST', '/api/orders', { phone: '+7 (701) 222-00-21', name: 'Покупатель', city: 'Шымкент', status: 'paid' });
    let next = {}, added = 0;
    while (next) { const r = await h.manager('POST', '/api/base/from-crm', next); assert.equal(r.status, 403); break; }
    next = {};
    while (next) { const r = await h.admin('POST', '/api/base/from-crm', next); assert.equal(r.status, 200); added += r.data.added; next = r.data.next; }
    assert.ok(added >= 2, 'added ' + added);
    const b = await h.one("SELECT * FROM base_clients WHERE phone = '77012220021'");
    assert.deepEqual([b.bought, b.city, b.source], [1, 'Шымкент', 'orders']);
    let r = await h.manager('GET', '/api/base?q=' + encodeURIComponent('шымкент') + '&bought=yes');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.clients.map((x) => x.phone), ['77012220021']);
    r = await h.manager('GET', '/api/base?q=8701222002');
    assert.ok(r.data.clients.some((x) => x.phone === '77012220020' && x.chatId));
    assert.equal((await h.manager('POST', '/api/base/import', { rows: [{ phone: '87012220099' }] })).status, 403);
    assert.equal((await h.manager('DELETE', '/api/base/' + b.id)).status, 403);
    assert.equal((await h.manager('PATCH', '/api/base/' + b.id, { optOut: true })).status, 200);
    assert.equal((await h.manager('PATCH', '/api/base/' + b.id, { optOut: false })).status, 403);
    assert.equal((await h.admin('DELETE', '/api/base/' + b.id)).status, 200);
    assert.equal((await h.manager('POST', '/api/base/campaigns', { name: 'x', texts: ['y'] })).status, 403);
  });
});

describe('sending', { skip }, () => {
  let h, campaign, num;
  const add = async (n, extra = {}) => {
    const rows = Array.from({ length: n.length }, (_, i) => Object.assign({ phone: phone(n[i]), name: 'Айгуль' }, extra));
    for (let i = 0; i < rows.length; i += 200) assert.equal((await h.admin('POST', '/api/base/import', { rows: rows.slice(i, i + 200) })).status, 200);
  };
  const range = (from, n) => Array.from({ length: n }, (_, i) => from + i);
  const preview = (size = 10, c = campaign, who = h.admin) => who('POST', `/api/base/campaigns/${c}/preview`, { size });
  const send = (items, c = campaign) => h.admin('POST', `/api/base/campaigns/${c}/send`, { numberId: num, items });
  const sendNext = async (size = 10, c = campaign) => { const p = await preview(size, c); assert.equal(p.status, 200); return send(p.data.items, c); };
  const newCampaign = async (texts = ['Здравствуйте, {имя}! У нас новинка.'], extra = {}) => {
    const r = await h.admin('POST', '/api/base/campaigns', Object.assign({ name: 'Рассылка', texts }, extra));
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.id;
  };
  const reset = async () => {
    await h.admin('POST', '/api/base/stop', {});
    for (const t of ['base_sends', 'base_clients', 'outbox', 'messages', 'contacts', 'orders', 'agent_drafts']) await h.db.prepare('DELETE FROM ' + t).run();
    await h.db.prepare("DELETE FROM settings WHERE key LIKE 'send_%' OR key LIKE 'batch_%'").run();
    await h.at(almaty(12));
    await h.online();
  };
  // claims and acknowledges everything queued, minute by minute
  const deliver = async (ok = true) => {
    const got = [];
    for (let i = 0; i < 120; i++) {
      const items = await h.poll();
      if (!items.length && !(await h.one("SELECT 1 AS x FROM outbox WHERE status = 'queued' AND not_before != ''"))) break;
      for (const it of items) { got.push(it); await h.ack(it.id, ok, ok ? undefined : 'broken'); }
      await h.at(h.now() + 61000);
    }
    return got;
  };
  before(async () => {
    if (skip) return;
    h = await start();
    num = (await h.one('SELECT id FROM wa_numbers')).id;
    campaign = await newCampaign();
  });
  after(async () => { if (h) await h.mf.dispose(); });

  test('blocked goods and promises are refused when saving a campaign and when sending it', async () => {
    for (const texts of [['Мазь Псодерм снова в наличии'], ['ok', 'клобетазол'], ['фито-таблетки для вас'], ['вылечит за неделю']]) {
      const r = await h.admin('POST', '/api/base/campaigns', { name: 'x', texts });
      assert.equal(r.status, 400, texts.join());
    }
    let r = await h.admin('POST', '/api/base/campaigns', { name: 'x', texts: ['Псодермды алыңыз'] });
    assert.equal(r.data.error, 'Этот товар рассылать нельзя: в составе сильный гормон или состав не подтверждён');
    const p = await h.admin('POST', '/api/products', { name: 'Крем', price: 3000 });
    r = await h.admin('POST', '/api/base/campaigns', { name: 'x', texts: ['крем'], productId: p.data.id });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /состав/i);
    await h.admin('PATCH', '/api/agent/products/' + p.data.id, { kind: 'cosmetic', composition: 'вода, глицерин' });
    r = await h.admin('POST', '/api/base/campaigns', { name: 'x', texts: ['крем'], productId: p.data.id });
    assert.equal(r.status, 201);
    // the composition changes afterwards: the saved campaign cannot be sent any more
    assert.equal((await h.admin('PATCH', '/api/agent/products/' + p.data.id, { composition: 'вода, бетаметазон' })).status, 200);
    assert.equal((await h.admin('PATCH', '/api/agent/products/' + p.data.id, { agentOk: true })).status, 400);
    r = await h.admin('POST', `/api/base/campaigns/${r.data.id}/preview`, {});
    assert.equal(r.status, 400);
    assert.match(r.data.error, /бетаметазон/);
  });

  test('preview shows final texts with the STOP line; sending queues chats a minute apart without blocking replies', async () => {
    await reset();
    await add(range(1, 12));
    await h.admin('POST', '/api/base/import', { rows: [{ phone: phone(13) }] });
    await h.event('77017770000', 'Есть вопрос', {}, { id: 'OLD' });
    const p = await preview(25);
    assert.equal(p.data.items.length, 13);
    assert.ok(p.data.items.every((x) => x.text.endsWith('\n\n' + STOP_LINE)));
    assert.ok(p.data.items.some((x) => x.text.startsWith('Здравствуйте! ')));
    assert.equal((await h.q('SELECT * FROM outbox')).length, 0, 'preview writes nothing');
    const r = await send(p.data.items.slice(0, 3));
    assert.deepEqual([r.data.queued, r.data.skipped], [3, 0]);
    const box = await h.q('SELECT not_before FROM outbox ORDER BY id');
    assert.equal(Date.parse(box[1].not_before) - Date.parse(box[0].not_before), 60000);
    assert.equal(Date.parse(box[2].not_before) - Date.parse(box[1].not_before), 60000);
    const chats = (await h.admin('GET', '/api/chats')).data.chats;
    assert.equal(chats.filter((c) => c.preview.startsWith('Вы: Здравствуйте')).length, 3);
    assert.ok(chats.filter((c) => c.preview.startsWith('Вы: ')).every((c) => c.traffic === 'old'));
    // a reply in a chat goes out at once, together with at most one batch message
    const chat = chats.find((c) => c.preview.includes('Есть вопрос'));
    assert.equal((await h.admin('POST', `/api/chats/${chat.id}/send`, { text: 'Отвечаем' })).status, 200);
    let items = await h.poll();
    assert.deepEqual(items.map((x) => x.text.slice(0, 8)).sort(), ['Здравств', 'Отвечаем'].sort());
    assert.equal((await h.poll()).length, 0, 'the next one not before a minute');
    await h.at(h.now() + 61000);
    items = await h.poll();
    assert.equal(items.length, 1);
    // inquiries: the chats we opened are not new inquiries, also after the client answers
    const day = new Date(h.now() + 5 * 3600000).toISOString().slice(0, 10);
    let inq = (await h.admin('GET', `/api/inquiries?from=${day}&to=${day}`)).data;
    assert.equal(inq.total, 1);
    await h.event(items[0].to, 'да, интересно');
    inq = (await h.admin('GET', `/api/inquiries?from=${day}&to=${day}`)).data;
    assert.deepEqual([inq.total, inq.old, inq.returning], [2, 0, 1]);
  });

  test('hours, offline connector, 14 days, 3 days, open order, same campaign', async () => {
    await reset();
    await add(range(1, 5));
    for (const t of [almaty(8, 59), almaty(21)]) {
      await h.at(t);
      const p = await preview();
      assert.match(p.data.blocked, /09:00/);
      assert.equal((await send(p.data.items)).status, 409);
    }
    await h.at(almaty(20, 58));
    let r = await sendNext();
    assert.equal(r.data.queued, 2, 'only what fits before 21:00');
    await h.admin('POST', '/api/base/stop', {});
    assert.equal((await h.q('SELECT * FROM contacts')).length, 0, 'chats we opened and took back disappear');
    assert.equal((await h.one('SELECT COUNT(*) AS n FROM messages')).n, 0);
    assert.equal((await h.one('SELECT SUM(sends) AS n FROM base_clients')).n, 0);
    await h.at(almaty(12));
    await h.db.prepare('UPDATE connector SET last_seen_at = ?').bind(new Date(h.now() - 600000).toISOString()).run();
    assert.match((await preview()).data.blocked, /не на связи/);
    await h.online();
    // 1 has an open order, 2 wrote yesterday, 3 got a campaign 5 days ago, 4 got this one 20 days ago, 5 is free
    await h.admin('POST', '/api/orders', { phone: phone(1), name: 'x' });
    await h.event(phone(2), 'привет', {}, { ts: Math.floor((h.now() - 86400000) / 1000) });
    await h.db.prepare('UPDATE base_clients SET last_sent_at = ? WHERE phone = ?').bind(new Date(h.now() - 5 * 86400000).toISOString(), phone(3)).run();
    const c4 = await h.one('SELECT id FROM base_clients WHERE phone = ?', phone(4));
    await h.db.prepare("INSERT INTO base_sends (campaign_id, client_id, number_id, text, status, created_at) VALUES (?, ?, ?, 't', 'sent', ?)")
      .bind(campaign, c4.id, num, new Date(h.now() - 20 * 86400000).toISOString()).run();
    const p = await preview();
    assert.deepEqual(p.data.items.map((x) => x.phone), [phone(5)]);
    const other = await newCampaign(['Другая']);
    assert.deepEqual((await preview(10, other)).data.items.map((x) => x.phone).sort(), [phone(4), phone(5)]);
    // the server checks again: a crafted list cannot reach the others
    const all = await h.q('SELECT id FROM base_clients');
    r = await send(all.map((x) => ({ clientId: x.id, variant: 0 })));
    assert.deepEqual([r.data.queued, r.data.skipped], [1, 4]);
    assert.equal((await preview()).data.items.length, 0, 'never twice');
  });

  test('100 first messages per number and day', async () => {
    await reset();
    await h.at(almaty(9));
    await add(range(1, 130));
    for (let i = 0; i < 4; i++) {
      const r = await sendNext(25);
      assert.equal(r.data.queued, 25);
    }
    const p = await preview(25);
    assert.equal(p.data.items.length, 0);
    assert.match(p.data.blocked, /100/);
    const left = await h.q('SELECT id FROM base_clients WHERE sends = 0 LIMIT 1');
    assert.equal((await send([{ clientId: left[0].id, variant: 0 }])).status, 409);
    await h.at(almaty(9) + 86400000);
    await h.online();
    assert.equal((await preview(25)).data.items.length, 25, 'a new day');
  });

  test('STOP (Russian and Kazakh) stops the client and cancels what is queued; other answers count as replies; the report', async () => {
    await reset();
    await add(range(1, 6), { product: 'отпариватель' });
    assert.equal((await sendNext(10)).data.queued, 6);
    const got = await deliver();
    assert.equal(got.length, 6);
    await h.conn('POST', '/api/connector/events', { events: [{ kind: 'status', id: 'X' + got[0].id, status: 'read', numberPhone: '77011110000', waId: got[0].to }] });
    await h.event(got[0].to, 'Жазбаңыз');
    await h.event(got[1].to, 'стоп');
    await h.event(got[2].to, 'не нужно пока, напишите позже');
    await h.event(got[3].to, 'Беру');
    assert.equal((await h.admin('POST', '/api/orders', { phone: got[3].to, name: 'x', sum: 9900 })).status, 201);
    const st = async (p) => h.one('SELECT status, opt_out FROM base_clients WHERE phone = ?', p);
    assert.equal((await st(got[0].to)).opt_out, 1);
    assert.equal((await st(got[1].to)).opt_out, 1);
    assert.deepEqual(await st(got[2].to), { status: 'replied', opt_out: 0 });
    assert.deepEqual(await st(got[3].to), { status: 'ordered', opt_out: 0 });
    assert.deepEqual(await st(got[4].to), { status: 'sent', opt_out: 0 });
    const state = (await h.manager('GET', '/api/base/sending')).data;
    const rep = state.campaigns.find((c) => c.id === campaign).report;
    assert.deepEqual([rep.sent, rep.replied, rep.stopped, rep.orders, rep.sum], [6, 4, 2, 1, 9900]);
    assert.ok(rep.seen >= 1 && rep.delivered >= 1, JSON.stringify(rep));
    // STOP before the message left: it is cancelled
    await add([20, 21]);
    await h.at(h.now() + 15 * 86400000);
    await h.at(almaty(12) + 15 * 86400000);
    await h.online();
    assert.equal((await sendNext(10, await newCampaign(['Ещё раз']))).status, 200);
    const queued = await h.one("SELECT to_ext FROM outbox WHERE status = 'queued' ORDER BY id DESC LIMIT 1");
    await h.event(queued.to_ext, 'не пишите мне больше');
    assert.equal((await h.one("SELECT COUNT(*) AS n FROM outbox WHERE status = 'queued' AND to_ext = ?", queued.to_ext)).n, 0);
    assert.equal((await st(queued.to_ext)).opt_out, 1);
    assert.ok(!(await preview(25)).data.items.some((x) => x.phone === queued.to_ext));
  });

  test('a refusal already in an old chat keeps the client out', async () => {
    await reset();
    await add([1]);
    await h.event(phone(1), 'больше не пишите', {}, { ts: Math.floor((h.now() - 40 * 86400000) / 1000) });
    await h.db.prepare('UPDATE base_clients SET opt_out = 0').run();
    assert.equal((await preview()).data.items.length, 0);
    assert.equal((await h.one('SELECT opt_out FROM base_clients')).opt_out, 1);
  });

  test('three failures in a row stop the number; «Продолжить» is for the admin; a banned number stops too', async () => {
    await reset();
    await add(range(1, 10));
    await sendNext(10);
    for (let i = 0; i < 3; i++) {
      const items = await h.poll();
      await h.ack(items[0].id, false, 'broken');
      await h.at(h.now() + 61000);
    }
    assert.equal((await h.one("SELECT COUNT(*) AS n FROM outbox WHERE status = 'queued'")).n, 0, 'the rest is cancelled');
    let state = (await h.admin('GET', '/api/base/sending')).data;
    assert.match(state.numbers[0].stop.reason, /подряд/);
    assert.equal((await sendNext(10)).status, 409);
    assert.equal((await h.manager('POST', '/api/base/resume', { numberId: num })).status, 403);
    await h.at(h.now() + 1000);
    assert.equal((await h.admin('POST', '/api/base/resume', { numberId: num })).status, 200);
    assert.ok((await sendNext(10)).data.queued > 0);
    await h.conn('POST', '/api/connector/state', { state: 'banned' });
    assert.equal((await h.one("SELECT COUNT(*) AS n FROM outbox WHERE status = 'queued'")).n, 0);
    assert.equal((await h.admin('POST', '/api/base/resume', { numberId: num })).status, 409);
    state = (await h.admin('GET', '/api/base/sending')).data;
    assert.match(state.numbers[0].stop.reason, /заблокирован/);
    await h.online();
    assert.equal((await h.admin('POST', '/api/base/resume', { numberId: num })).status, 200);
  });

  test('more than 8 % «СТОП» after 25 sent stops the campaign number', async () => {
    await reset();
    await h.at(almaty(9));
    await add(range(1, 50));
    await sendNext(25);
    const got = await deliver();
    assert.equal(got.length, 25);
    await h.event(got[0].to, 'стоп');
    await h.event(got[1].to, 'стоп');
    await sendNext(10);
    assert.equal((await h.admin('GET', '/api/base/sending')).data.numbers[0].stop, null, '8 % exactly is allowed');
    await h.event(got[2].to, 'стоп');
    const state = (await h.admin('GET', '/api/base/sending')).data;
    assert.match(state.numbers[0].stop.reason, /СТОП/);
    assert.equal(state.numbers[0].queued, 0);
  });

  test('10 000 contacts: import finishes within the D1 free plan (rows written are reported)', async () => {
    await reset();
    let vcf = '';
    for (let i = 0; i < 2000; i++) vcf += `BEGIN:VCARD\nVERSION:3.0\nFN:Контакт ${i}\nTEL;TYPE=CELL:+7702${String(1000000 + i)}\nEND:VCARD\n`;
    let csv = 'Телефон;Имя;Товар\n';
    for (let i = 0; i < 8000; i++) csv += `8705${1000000 + i};Клиент;отпариватель\n`;
    const table = files.parseDelimited(csv);
    const sets = [{ source: 'phonebook', rows: files.vcfRows(vcf) }, { rows: files.tableRows(table, files.detectColumns(table), 'no') }];
    await h.T({ written: 0 });
    const t0 = Date.now();
    let added = 0;
    for (const s of sets) {
      for (let i = 0; i < s.rows.length; i += 200) {
        const r = await h.admin('POST', '/api/base/import', { source: s.source, rows: s.rows.slice(i, i + 200) });
        assert.equal(r.status, 200);
        added += r.data.added;
      }
    }
    const written = (await h.T()).written;
    console.log(`# 10000 rows imported: ${written} D1 rows written, ${Math.round((Date.now() - t0) / 1000)} s`);
    assert.equal(added, 10000);
    assert.ok(written < 100000, String(written));
    const t1 = Date.now();
    assert.equal((await preview(25)).data.items.length, 25);
    const list = await h.admin('GET', '/api/base?client=unknown');
    assert.deepEqual([list.data.total, list.data.found, list.data.unknown], [10000, 2000, 2000]);
    console.log(`# preview + list over 10000: ${Date.now() - t1} ms`);
  });
});
