/* Bikas CRM: «Клиентская база» (import, list, sending) and «ИИ-менеджер». Plain JS, no build step.
   The first part reads files (works in the browser as window.ClientFiles and in Node for the tests), the second is the UI
   that app.js creates with window.ClientsUI(ctx). Files are read on the device; only the rows are sent to the CRM. */
(function (root) {
'use strict';

/* ---------- reading files ---------- */
// TSV (pasted from Google Sheets) or CSV with «;» or «,», quoted cells with line breaks.
function parseDelimited(text) {
  text = String(text || '').replace(/^\ufeff/, '');
  var head = text.slice(0, text.indexOf('\n') < 0 ? text.length : text.indexOf('\n'));
  var sep = head.indexOf('\t') >= 0 ? '\t' : head.split(';').length > head.split(',').length ? ';' : ',';
  var rows = [], row = [], cell = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (q) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else q = false;
    } else if (ch === '"' && cell === '' && sep !== '\t') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

function decodeQp(s) {
  var bytes = [];
  for (var i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
    else { var e = new TextEncoder().encode(s[i]); for (var k = 0; k < e.length; k++) bytes.push(e[k]); }
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
}
// vCard 2.1 / 3.0 / 4.0 -> [{name, phones: []}]
function parseVcf(text) {
  var raw = String(text || '').replace(/^\ufeff/, '').split(/\r\n|\n|\r/), lines = [];
  for (var i = 0; i < raw.length; i++) {
    var l = raw[i];
    if (lines.length && /^[ \t]/.test(l)) { lines[lines.length - 1] += l.slice(1); continue; }  // folded line
    while (/ENCODING=QUOTED-PRINTABLE|;QUOTED-PRINTABLE/i.test(l.split(':')[0]) && /=$/.test(l) && i + 1 < raw.length) l = l.slice(0, -1) + raw[++i];
    lines.push(l);
  }
  var out = [], card = null;
  lines.forEach(function (line) {
    var at = line.indexOf(':');
    if (at < 0) return;
    var head = line.slice(0, at), value = line.slice(at + 1);
    var parts = head.split(';'), key = parts[0].replace(/^[^.]*\./, '').toUpperCase();
    if (key === 'BEGIN' && /vcard/i.test(value)) { card = { fn: '', n: '', phones: [] }; return; }
    if (!card) return;
    if (key === 'END') { out.push({ name: card.fn || card.n, phones: card.phones }); card = null; return; }
    if (/QUOTED-PRINTABLE/i.test(head)) value = decodeQp(value);
    value = value.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
    if (key === 'FN') card.fn = value.trim();
    else if (key === 'N') { var n = value.split(';'); card.n = [n[1], n[2], n[0]].filter(Boolean).join(' ').trim(); }
    else if (key === 'TEL') { var t = value.replace(/^tel:/i, '').split(';')[0].trim(); if (t) card.phones.push(t); }
  });
  return out;
}

// XLSX is a zip of XML files; the browser's own DecompressionStream unpacks it (no library).
async function unzip(buf) {
  var dv = new DataView(buf), u8 = new Uint8Array(buf), end = -1;
  for (var i = u8.length - 22; i >= 0 && i > u8.length - 65558; i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('Это не файл XLSX');
  var count = dv.getUint16(end + 10, true), p = dv.getUint32(end + 16, true), files = {};
  for (var n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    var method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nameLen = dv.getUint16(p + 28, true);
    var skip = dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
    var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
    var start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    files[name] = { method: method, data: u8.subarray(start, start + size) };
    p += 46 + nameLen + skip;
  }
  return files;
}
async function inflate(f) {
  if (!f) return '';
  if (f.method === 0) return new TextDecoder().decode(f.data);
  var stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}
function xmlText(s) {
  return s.replace(/&#(x?)([0-9a-fA-F]+);/g, function (m, x, n) { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function tTexts(xml) {
  var out = '', m, re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  while ((m = re.exec(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '')))) out += m[1];
  return xmlText(out);
}
async function readXlsx(buf) {
  var files = await unzip(buf);
  var sheets = Object.keys(files).filter(function (n) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(n); })
    .sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); });
  if (!sheets.length) throw new Error('В файле нет листа с таблицей');
  var shared = (await inflate(files['xl/sharedStrings.xml'])).match(/<si>[\s\S]*?<\/si>|<si\/>/g) || [];
  var strings = shared.map(tTexts);
  var xml = await inflate(files[sheets[0]]), rows = [], rm, rowRe = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g;
  while ((rm = rowRe.exec(xml))) {
    var row = [], cm, cellRe = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    while ((cm = cellRe.exec(rm[1]))) {
      var ref = /r="([A-Z]+)\d+"/.exec(cm[1]), type = /t="(\w+)"/.exec(cm[1]), body = cm[2] || '';
      var col = row.length;
      if (ref) { col = 0; for (var i = 0; i < ref[1].length; i++) col = col * 26 + ref[1].charCodeAt(i) - 64; col--; }
      var v = /<v>([\s\S]*?)<\/v>/.exec(body), val = v ? xmlText(v[1]) : '';
      if (type && type[1] === 's') val = strings[parseInt(val, 10)] || '';
      else if (type && type[1] === 'inlineStr') val = tTexts(body);
      else if (/^\d(\.\d+)?E\+?\d+$/i.test(val)) val = Number(val).toFixed(0);
      while (row.length < col) row.push('');
      row[col] = val;
    }
    if (row.some(function (c) { return String(c).trim() !== ''; })) rows.push(row);
  }
  return rows;
}

/* ---------- columns ---------- */
var FIELDS = [['', '— не нужно —'], ['phone', 'Телефон'], ['name', 'Имя'], ['name2', 'Фамилия'], ['product', 'Товар / интерес'], ['date', 'Дата'], ['city', 'Город'], ['bought', 'Покупал / статус'], ['note', 'Заметка']];
var HEADERS = [['phone', /телефон|номер|phone|whatsapp|ватсап|^тел/i], ['name2', /фамил|last name|family name/i], ['name', /имя|фио|клиент|first name|^name$|аты/i],
  ['product', /товар|продукт|product|интерес|что брал|что спраш/i], ['date', /дата|date|когда/i], ['city', /город|city|қала/i],
  ['bought', /купил|покуп|статус|оплат|bought|status/i], ['note', /коммент|заметк|примеч|note/i]];
function looksPhone(v) { var d = String(v || '').replace(/\D/g, ''); return d.length >= 10 && d.length <= 15 && !/^\d{4}-\d\d-\d\d|^\d\d\.\d\d\.\d{4}/.test(String(v).trim()); }
function looksDate(v) { return /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./]\d{1,2}[./]\d{2,4})/.test(String(v || '').trim()); }
// A Google Contacts CSV: «First Name», «Last Name», «Phone 1 - Value» with several numbers joined by « ::: ».
function isGoogleContacts(table) {
  return !!table.length && table[0].some(function (h) { return /^phone \d+ - value$/i.test(String(h).trim()); });
}
function googleRows(table) {
  var h = table[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var at = function (names) { return names.map(function (n) { return h.indexOf(n); }).filter(function (i) { return i >= 0; }); };
  var nameCols = at(['first name', 'given name', 'middle name', 'additional name', 'last name', 'family name']), whole = at(['name']);
  var phones = []; h.forEach(function (x, i) { if (/^phone \d+ - value$/.test(x)) phones.push(i); });
  var out = [];
  table.slice(1).forEach(function (r) {
    var name = nameCols.map(function (i) { return r[i] || ''; }).filter(Boolean).join(' ') || (whole.length ? r[whole[0]] || '' : '');
    var seen = {};
    phones.forEach(function (i) {
      String(r[i] || '').split(':::').forEach(function (p) { p = p.trim(); if (p && !seen[p]) { seen[p] = 1; out.push({ phone: p, name: name }); } });
    });
  });
  return out;
}
function vcfRows(text) {
  var out = [];
  parseVcf(text).forEach(function (c) { var seen = {}; c.phones.forEach(function (p) { if (!seen[p]) { seen[p] = 1; out.push({ phone: p, name: c.name }); } }); });
  return out;
}
// {header: true when the first line is titles, cols: ['phone', 'name', '', ...]}
function detectColumns(table) {
  var width = table.reduce(function (w, r) { return Math.max(w, r.length); }, 0), cols = [];
  for (var i = 0; i < width; i++) cols.push('');
  var header = !!table.length && !table[0].some(looksPhone) && table[0].some(function (h) { return HEADERS.some(function (x) { return x[1].test(String(h).trim()); }); });
  var taken = {};
  if (header) table[0].forEach(function (h, i) {
    for (var k = 0; k < HEADERS.length; k++) {
      var f = HEADERS[k][0];
      if (!taken[f] && HEADERS[k][1].test(String(h).trim())) { cols[i] = f; taken[f] = 1; return; }
    }
  });
  var sample = table.slice(header ? 1 : 0, 60);
  var share = function (i, test) {
    var n = 0, ok = 0;
    sample.forEach(function (r) { if (String(r[i] || '').trim()) { n++; if (test(r[i])) ok++; } });
    return n ? ok / n : 0;
  };
  var guess = function (field, test) {
    if (taken[field]) return;
    var best = -1, score = 0.5;
    for (var i = 0; i < width; i++) if (!cols[i]) { var s = share(i, test); if (s > score) { best = i; score = s; } }
    if (best >= 0) { cols[best] = field; taken[field] = 1; }
  };
  guess('phone', looksPhone);
  guess('date', looksDate);
  guess('name', function (v) { return /^\p{L}[\p{L} .'-]{1,40}$/u.test(String(v).trim()); });
  return { header: header, cols: cols };
}
// mode: 'yes' | 'no' | 'column'
function tableRows(table, map, mode) {
  return table.slice(map.header ? 1 : 0).map(function (r) {
    var o = {};
    map.cols.forEach(function (f, i) { if (f) { var v = String(r[i] == null ? '' : r[i]).trim(); if (v) o[f] = o[f] ? o[f] + ' ' + v : v; } });
    if (o.name2) { o.name = [o.name, o.name2].filter(Boolean).join(' '); delete o.name2; }
    var b = String(o.bought || '').toLowerCase();
    o.bought = mode === 'yes' || (mode === 'column' && !/^не[ т]|^нет|отказ/.test(b) && /^(да|yes|true|1$|\+|купил|куплен|покупал|оплач|отправлен|получ|доставлен|paid)/.test(b));
    return o;
  });
}
var files = { parseDelimited: parseDelimited, parseVcf: parseVcf, readXlsx: readXlsx, detectColumns: detectColumns, tableRows: tableRows, isGoogleContacts: isGoogleContacts, googleRows: googleRows, vcfRows: vcfRows, FIELDS: FIELDS };
// Node (the tests) takes only the readers.
if (typeof module === 'object' && module.exports) { module.exports = files; return; }
root.ClientFiles = files;

/* =================================================================================================================
   The screens. app.js creates them with window.ClientsUI({S, esc, fmt, api, run, toast, doRender, openCard, ...}).
   Every input carries data-bx="object.field": its value is kept in the state, so a repaint never loses it.
   ================================================================================================================= */
root.ClientsUI = function (x) {
  var S = x.S, esc = x.esc, fmt = x.fmt, api = x.api, toast = x.toast;
  var B; // state of the two screens
  function fresh() {
    if (B) recDrop();   // signing out must not leave the microphone on
    B = {
      view: 'list', list: null, q: { q: '', bought: '', product: '', status: '', client: '', olderMonths: '', optout: '' }, page: 0, sel: {}, seq: 0,
      imp: { paste: '', table: null, map: null, rows: null, kind: '', name: '', mode: 'no', russia: false, num: '', done: 0, busy: false, res: null, error: '' }, crm: '',
      send: null, form: null, batch: null, size: 25, num: 0, sending: false,
      agent: null, tg: { token: '', chat: '', list: null }, cards: {}, core: null, fee: null, test: { msgs: [], text: '', product: '', busy: false }, draftBusy: false, paidBusy: false, err: '',
      rec: null, replace: '', up: ''
    };
  }
  fresh();
  var paint = function () { x.doRender(true); };
  var STATUS = { 'new': 'не писали', queued: 'в очереди', sent: 'отправлено', replied: 'ответил', ordered: 'заказал', failed: 'не дошло' };
  function chip(on, act, value, label) {
    return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="' + act + '" data-v="' + value + '">' + label + '</button>';
  }
  function select(bx, value, options, label) {
    return '<div class="fld"><label>' + label + '<select data-bx="' + bx + '">' + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select></label></div>';
  }
  function input(bx, value, label, extra) {
    return '<div class="fld"><label>' + label + '<input type="text" autocomplete="off" data-bx="' + bx + '" value="' + esc(value) + '"' + (extra || '') + '></label></div>';
  }
  function area(bx, value, label, ph) {
    return '<div class="fld"><label>' + label + '<textarea class="ta90" data-bx="' + bx + '" placeholder="' + esc(ph || '') + '">' + esc(value) + '</textarea></label></div>';
  }
  function fail(e) { toast('Не получилось: ' + e.message, 'err'); }

  /* ---------- the list ---------- */
  async function loadList() {
    var my = ++B.seq, qs = 'page=' + B.page;
    Object.keys(B.q).forEach(function (k) { if (B.q[k]) qs += '&' + k + '=' + encodeURIComponent(B.q[k]); });
    try {
      var d = await api('GET', '/api/base?' + qs);
      if (my !== B.seq) return;
      B.list = d; B.err = ''; paintRows();
    } catch (e) { if (e.status !== 401) { B.err = e.message; paintRows(); } }
  }
  function paintRows() { var el = document.getElementById('bx-rows'); if (el) el.innerHTML = rowsHTML(); else paint(); }
  function rowsHTML() {
    var d = B.list;
    if (B.err) return '<div class="notice">Не загрузилось: ' + esc(B.err) + '</div>';
    if (!d) return '<div class="empty">Загружаем…</div>';
    var head = '<div class="muted fs14">Всего в базе: <b>' + d.total + '</b>, покупали: ' + d.bought + ', просили не писать: ' + d.optout +
      (d.unknown ? ', из телефона без отметки: <b>' + d.unknown + '</b>' : '') + '. Найдено: <b>' + d.found + '</b></div>';
    var marks = S.admin ? '<div class="row-flex"><button type="button" class="btn sm" data-act="bx-mark" data-v="1">Это клиенты</button>' +
      '<button type="button" class="btn sm" data-act="bx-mark" data-v="0">Не клиенты</button>' +
      '<small class="muted">Отмеченные галочкой, а без галочек — все найденные.</small></div>' : '';
    var rows = d.clients.map(function (c) {
      var tags = (c.isClient === 0 ? '<span class="badge bx-tag s-pay">из телефона: клиент?</span> ' : c.isClient === -1 ? '<span class="badge bx-tag s-cancel">не клиент</span> ' : '') +
        (c.optOut ? '<span class="badge bx-tag s-cancel">не писать</span> ' : '') + (c.bought ? '<span class="badge bx-tag s-paid">покупал</span> ' : '');
      return '<div class="bx-row">' + (S.admin ? '<input type="checkbox" data-bxsel="' + c.id + '"' + (B.sel[c.id] ? ' checked' : '') + ' aria-label="Отметить">' : '') +
        '<div class="bx-main"><div><b>' + esc(c.name || 'Без имени') + '</b> <span class="muted">+' + esc(c.phone) + '</span></div>' +
        '<div class="fs14 muted">' + [c.city, c.product, c.lastOrderAt ? 'заказ ' + c.lastOrderAt : '', STATUS[c.status]].filter(Boolean).map(esc).join(' · ') + '</div>' +
        '<div class="row-flex">' + tags + (c.chatId ? '<button type="button" class="lnk" data-act="bx-chat" data-v="' + c.chatId + '">Открыть чат</button>' : '') +
        '<button type="button" class="lnk" data-act="bx-optout" data-v="' + c.id + '" data-o="' + (c.optOut ? 1 : 0) + '">' + (c.optOut ? 'Можно писать' : 'Не писать') + '</button>' +
        (S.admin ? '<button type="button" class="lnk" data-act="bx-del" data-v="' + c.id + '">Удалить</button>' : '') + '</div></div></div>';
    }).join('') || '<div class="empty">' + (d.total ? 'Ничего не найдено.' : 'База пуста. Откройте «Загрузка» и добавьте клиентов.') + '</div>';
    var pages = d.found > 50 ? '<div class="row-flex"><button type="button" class="btn sm" data-act="bx-page" data-v="-1"' + (B.page ? '' : ' disabled') + '>Назад</button>' +
      '<span class="muted">Страница ' + (B.page + 1) + ' из ' + Math.ceil(d.found / 50) + '</span>' +
      '<button type="button" class="btn sm" data-act="bx-page" data-v="1"' + ((B.page + 1) * 50 < d.found ? '' : ' disabled') + '>Дальше</button></div>' : '';
    return head + marks + rows + pages;
  }
  function listHTML() {
    var products = (B.list && B.list.products) || [];
    return '<div class="card col12"><div class="fld"><label>Поиск: имя, телефон, город<input type="search" data-bx="q.q" value="' + esc(B.q.q) + '" autocomplete="off"></label></div>' +
      '<div class="bx-filters">' +
      select('q.bought', B.q.bought, [['', 'все'], ['yes', 'покупали'], ['no', 'не покупали']], 'Покупки') +
      select('q.product', B.q.product, [['', 'любой']].concat(products.map(function (p) { return [p, p]; })), 'Товар') +
      select('q.status', B.q.status, [['', 'любой']].concat(Object.keys(STATUS).map(function (k) { return [k, STATUS[k]]; })), 'Рассылка') +
      select('q.client', B.q.client, [['', 'все'], ['yes', 'клиенты'], ['unknown', 'из телефона, не отмечены'], ['no', 'не клиенты']], 'Кто это') +
      select('q.olderMonths', B.q.olderMonths, [['', 'неважно'], ['1', 'старше 1 мес.'], ['3', 'старше 3 мес.'], ['6', 'старше 6 мес.'], ['12', 'старше года']], 'Последний заказ') +
      select('q.optout', B.q.optout, [['', 'все'], ['1', 'только «не писать»']], 'Отказы') +
      '</div><div id="bx-rows" class="col12">' + rowsHTML() + '</div></div>';
  }

  /* ---------- import ---------- */
  function setTable(table, name) {
    var I = B.imp;
    Object.assign(I, { table: null, map: null, rows: null, kind: '', name: name, done: 0, res: null, error: '' });
    if (!table.length) I.error = 'В файле или тексте нет строк.';
    else if (files.isGoogleContacts(table)) { I.kind = 'phonebook'; I.rows = files.googleRows(table); }
    else { I.kind = 'table'; I.table = table; I.map = files.detectColumns(table); I.mode = I.map.cols.indexOf('bought') >= 0 ? 'column' : 'no'; }
    paint();
  }
  async function readFile(file) {
    try {
      var name = file.name.toLowerCase();
      if (/\.xlsx$/.test(name)) return setTable(await files.readXlsx(await file.arrayBuffer()), file.name);
      var text = await file.text();
      if (/\.vcf$/.test(name) || /^\s*BEGIN:VCARD/i.test(text)) {
        Object.assign(B.imp, { table: null, map: null, kind: 'phonebook', rows: files.vcfRows(text), name: file.name, done: 0, res: null, error: '' });
        return paint();
      }
      if (/\ufffd/.test(text.slice(0, 2000))) text = new TextDecoder('windows-1251').decode(await file.arrayBuffer());
      setTable(files.parseDelimited(text), file.name);
    } catch (e) { B.imp.error = 'Не получилось прочитать файл: ' + e.message + '. Сохраните таблицу как CSV или XLSX.'; paint(); }
  }
  async function doImport() {
    var I = B.imp;
    if (I.busy) return;
    if (I.kind === 'table' && I.map.cols.indexOf('phone') < 0) return toast('Укажите, в каком столбце телефон', 'err');
    if (B.send && B.send.numbers.length > 1 && I.num === '') return toast('Выберите, на какой телефон писали эти клиенты', 'err');
    var rows = I.kind === 'table' ? files.tableRows(I.table, I.map, I.mode) : I.rows;
    I.busy = true; I.error = '';
    if (!I.res) I.res = { added: 0, updated: 0, bad: 0, duplicates: 0, skipped: 0, total: rows.length };
    paint();
    try {
      for (; I.done < rows.length; I.done += 200) {
        var d = await api('POST', '/api/base/import', { rows: rows.slice(I.done, I.done + 200), source: I.kind === 'phonebook' ? 'phonebook' : 'import', russia: I.russia, numberId: Number(I.num) || 0 });
        ['added', 'updated', 'bad', 'duplicates', 'skipped'].forEach(function (k) { I.res[k] += d[k] || 0; });
        var el = document.getElementById('bx-progress'); if (el) el.textContent = 'Загружено ' + Math.min(I.done + 200, rows.length) + ' из ' + rows.length;
      }
      toast('Готово', 'ok');
    } catch (e) { I.error = 'Загрузка остановилась: ' + e.message + '. Нажмите «Продолжить» — уже загруженное не задвоится.'; }
    I.busy = false; B.list = null; paint();
  }
  async function fromCrm() {
    var next = {}, added = 0, updated = 0;
    B.crm = 'Добавляем…'; paint();
    try {
      while (next) { var d = await api('POST', '/api/base/from-crm', next); added += d.added; updated += d.updated; next = d.next; }
      B.crm = 'Из чатов и заказов добавлено: ' + added + ', дополнено: ' + updated + '.';
    } catch (e) { B.crm = 'Не получилось: ' + e.message; }
    B.list = null; paint();
  }
  function importHTML() {
    var I = B.imp, preview = '';
    if (I.kind === 'table') {
      var t = I.table, start = I.map.header ? 1 : 0, width = I.map.cols.length;
      var head = I.map.cols.map(function (f, i) {
        return '<th><select data-bxcol="' + i + '" aria-label="Что в столбце">' + files.FIELDS.map(function (o) {
          return '<option value="' + o[0] + '"' + (o[0] === f ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>' + (I.map.header ? '<small>' + esc(t[0][i] || '') + '</small>' : '') + '</th>';
      }).join('');
      var body = t.slice(start, start + 5).map(function (r) {
        var cells = ''; for (var i = 0; i < width; i++) cells += '<td>' + esc(String(r[i] || '').slice(0, 60)) + '</td>';
        return '<tr>' + cells + '</tr>';
      }).join('');
      preview = '<div class="fw6">Проверьте столбцы (первые 5 строк из ' + (t.length - start) + ')</div><div class="scroll"><table class="t"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>' +
        select('imp.mode', I.mode, [['no', 'Все в этом файле не покупали'], ['yes', 'Все в этом файле покупали'], ['column', 'По столбцу «Покупал / статус»']], 'Покупали ли');
    } else if (I.kind === 'phonebook') {
      preview = '<div class="fw6">Контакты из телефона: ' + I.rows.length + ' номеров</div>' +
        '<div class="notice">Здесь бывают и личные контакты. Им ничего не отправится, пока контакт не совпадёт с клиентом (чат, заказ, таблица) или вы не отметите «Это клиенты» в списке. ' +
        'Городские и зарубежные номера пропускаются.</div>' +
        '<label class="row-flex"><input type="checkbox" data-bx="imp.russia"' + (I.russia ? ' checked' : '') + '> Брать и российские номера (+7 9…)</label>' +
        I.rows.slice(0, 5).map(function (r) { return '<div class="fs14">' + esc(r.name || 'Без имени') + ' — ' + esc(r.phone) + '</div>'; }).join('');
    }
    // two phones: every client must hear from the number they know
    if (I.kind && B.send && B.send.numbers.length > 1) {
      preview += select('imp.num', I.num, [['', 'выберите']].concat(B.send.numbers.map(function (n) { return [n.id, (n.label ? n.label + ' ' : '') + '+' + n.phone]; }), [[0, 'не знаю / на оба']]), 'На какой телефон писали эти клиенты');
    }
    var res = I.res ? '<div class="notice">Добавлено: <b>' + I.res.added + '</b>, дополнено: ' + I.res.updated + ', повторы: ' + I.res.duplicates + ', неверный номер: ' + I.res.bad +
      (I.res.skipped ? ', пропущено (городские, зарубежные): ' + I.res.skipped : '') + '</div>' : '';
    var go = I.kind ? '<div class="row-flex"><button type="button" class="btn pri" data-act="bx-import"' + (I.busy ? ' disabled' : '') + '>' + (I.done && I.error ? 'Продолжить' : 'Загрузить в базу') + '</button>' +
      '<span class="muted" id="bx-progress">' + (I.busy ? 'Загружаем…' : '') + '</span></div>' : '';
    return '<div class="card col12"><div class="fw6">Из файла</div><small class="muted">Excel (XLSX), CSV, контакты телефона (VCF) или Google Контакты (CSV). Файл читается прямо на вашем устройстве.</small>' +
      '<input type="file" id="bx-file" accept=".xlsx,.csv,.tsv,.txt,.vcf" aria-label="Файл с клиентами">' +
      area('imp.paste', I.paste, 'Или скопируйте строки из Google Таблицы и вставьте сюда', 'Телефон, имя, товар…') +
      '<div><button type="button" class="btn" data-act="bx-parse">Разобрать вставленное</button></div>' +
      (I.name ? '<div class="muted">' + esc(I.name) + '</div>' : '') + (I.error ? '<div class="notice">' + esc(I.error) + '</div>' : '') + preview + go + res + '</div>' +
      '<div class="card col12"><div class="fw6">Из самой CRM</div><div><button type="button" class="btn" data-act="bx-crm">Добавить из чатов и заказов CRM</button></div>' + (B.crm ? '<div class="muted">' + esc(B.crm) + '</div>' : '') + '</div>';
  }

  /* ---------- sending ---------- */
  async function loadSending() {
    try { B.send = await api('GET', '/api/base/sending'); B.err = ''; }
    catch (e) { if (e.status === 401) return; B.err = e.message; }
    // no repaint under an open file dialog: a replaced file field would lose the chosen file
    if (B.view !== 'import' || B.imp.kind) paint();
  }
  function emptyForm() { return { id: 0, name: '', productId: '', t0: 'Здравствуйте, {имя}! ', t1: '', t2: '', bought: '', product: '', olderMonths: '', active: true, error: '' }; }
  function exampleText(t) {
    var p = x.products().filter(function (i) { return i.id === B.form.productId; })[0];
    var goods = p ? p.name : 'наш товар';
    return String(t).split('{имя}').join('Айгуль').split('{товар}').join(goods).trim() + '\n\n' + ((B.send && B.send.stopLine) || '');
  }
  function formHTML() {
    var F = B.form;
    var products = [['', 'без товара']].concat(x.products().filter(function (p) { return p.active !== false; }).map(function (p) { return [p.id, p.name]; }));
    var prev = [F.t0, F.t1, F.t2].filter(function (t) { return t.trim(); }).map(function (t, i) {
      return '<div class="bx-msg" id="bx-ex' + i + '">' + esc(exampleText(t)) + '</div>';
    }).join('');
    return '<div class="card col12"><div class="fw6">' + (F.id ? 'Изменить рассылку' : 'Новая рассылка') + '</div>' + input('form.name', F.name, 'Название (для себя)') +
      select('form.productId', F.productId, products, 'Товар') +
      '<small class="muted">В тексте {имя} заменится на имя клиента, {товар} — на товар. Вариантов до трёх, они чередуются.</small>' +
      area('form.t0', F.t0, 'Текст 1') + area('form.t1', F.t1, 'Текст 2 (не обязательно)') + area('form.t2', F.t2, 'Текст 3 (не обязательно)') +
      '<div class="fw6">Так увидит клиент</div>' + prev + '<small class="muted">Строка про СТОП добавляется всегда.</small>' +
      '<div class="bx-filters">' + select('form.bought', F.bought, [['', 'все'], ['yes', 'покупали'], ['no', 'не покупали']], 'Кому') +
      input('form.product', F.product, 'Интересовались товаром (слово)') +
      select('form.olderMonths', F.olderMonths, [['', 'неважно'], ['1', 'старше 1 мес.'], ['3', 'старше 3 мес.'], ['6', 'старше 6 мес.']], 'Последний заказ') + '</div>' +
      '<label class="row-flex"><input type="checkbox" data-bx="form.active"' + (F.active ? ' checked' : '') + '> Рассылка включена</label>' +
      (F.error ? '<div class="notice">' + esc(F.error) + '</div>' : '') +
      '<div class="row-flex"><button type="button" class="btn pri" data-act="bx-camp-save">Сохранить</button><button type="button" class="btn" data-act="bx-camp-close">Отмена</button></div></div>';
  }
  function batchHTML() {
    var b = B.batch;
    var rows = b.items.map(function (it, i) {
      return '<div class="bx-row"><div class="bx-main"><div><b>' + esc(it.name || 'Без имени') + '</b> <span class="muted">+' + esc(it.phone) + '</span></div><div class="bx-msg">' + esc(it.text) + '</div></div>' +
        '<button type="button" class="icon-btn" data-act="bx-drop" data-v="' + i + '" aria-label="Убрать из списка">✕</button></div>';
    }).join('');
    return '<div class="card col12"><div class="fw6">Проверьте список: ' + b.items.length + '</div>' +
      '<div class="muted fs14">Номер: ' + esc(b.numberLabel) + '. Сегодня уже отправлено ' + b.today + ' из ' + b.limit + '. Сообщения уходят по одному в минуту.</div>' +
      (b.blocked ? '<div class="notice">' + esc(b.blocked) + '</div>' : '') + (rows || '<div class="empty">Сейчас некому писать: все уже получали сообщения, в переписке или с открытым заказом.</div>') +
      '<div class="row-flex"><button type="button" class="btn pri" data-act="bx-send"' + (b.blocked || !b.items.length || B.sending ? ' disabled' : '') + '>Отправить ' + b.items.length + '</button>' +
      '<button type="button" class="btn" data-act="bx-batch-close">Отмена</button></div></div>';
  }
  function sendingHTML() {
    var d = B.send;
    if (B.err) return '<div class="notice">Не загрузилось: ' + esc(B.err) + '</div>';
    if (!d) return '<div class="empty">Загружаем…</div>';
    if (B.form) return formHTML();
    if (B.batch) return batchHTML();
    var nums = d.numbers.map(function (n) {
      return '<div class="post-row"><div><b>' + esc(n.label || '+' + n.phone) + '</b><div class="fs14 muted">' + (n.online ? 'на связи' : 'не на связи') + ' · сегодня ' + n.today + ' из ' + n.limit +
        (n.queued ? ' · в очереди ' + n.queued : '') + '</div>' + (n.stop ? '<div class="notice">Отправка остановлена. ' + esc(n.stop.reason) + '</div>' : '') + '</div>' +
        (n.stop && S.admin ? '<button type="button" class="btn sm" data-act="bx-resume" data-v="' + n.id + '">Продолжить</button>' : '') + '</div>';
    }).join('') || '<div class="notice">Нет номера WhatsApp, подключённого по QR.</div>';
    var queued = d.numbers.reduce(function (t, n) { return t + n.queued; }, 0);
    var sizes = chip(B.size === 10, 'bx-size', 10, 'по 10') + chip(B.size === 25, 'bx-size', 25, 'по 25');
    var pick = d.numbers.length > 1 ? select('num', B.num, [[0, 'выбрать самому CRM']].concat(d.numbers.map(function (n) { return [n.id, n.label || '+' + n.phone]; })), 'С какого номера') : '';
    var camps = d.campaigns.map(function (c) {
      var r = c.report, pct = function (v) { return r.sent ? ' (' + Math.round(v * 100 / r.sent) + '%)' : ''; };
      return '<div class="card col12"><div class="row-flex"><b>' + esc(c.name) + '</b>' + (c.active ? '' : ' <span class="badge bx-tag s-done">выключена</span>') + '</div>' +
        '<div class="fs14 muted">' + esc(String(c.texts[0] || '').slice(0, 120)) + '</div>' +
        '<div class="fs14">Отправлено ' + r.sent + (r.queued ? ', в очереди ' + r.queued : '') + (r.failed ? ', не дошло ' + r.failed : '') +
        (r.delivered ? ', доставлено ' + r.delivered : '') + (r.seen ? ', прочитано ' + r.seen : '') + '<br>Ответили ' + r.replied + pct(r.replied) + ', СТОП ' + r.stopped + pct(r.stopped) +
        '<br>Заказов ' + r.orders + ' на ' + fmt(r.sum) + '</div><div class="row-flex">' +
        (c.active ? '<button type="button" class="btn pri" data-act="bx-preview" data-v="' + c.id + '">Отправить ' + B.size + '</button>' : '') +
        (S.admin ? '<button type="button" class="btn" data-act="bx-camp-edit" data-v="' + c.id + '">Изменить</button>' : '') + '</div></div>';
    }).join('') || '<div class="card empty">Рассылок пока нет.</div>';
    return '<div class="card col12">' + nums + (d.inHours ? '' : '<div class="notice">Сейчас ночь: сообщения уходят только с 09:00 до 21:00 по Алматы.</div>') +
      '<div class="row-flex">' + sizes + '</div>' + pick +
      (queued ? '<div><button type="button" class="btn dng" data-act="bx-stop">Остановить отправку (' + queued + ')</button></div>' : '') +
      '<small class="muted">Ничего не отправляется без вашего нажатия.</small></div>' + camps +
      (S.admin ? '<div><button type="button" class="btn" data-act="bx-camp-new">Новая рассылка</button></div>' : '');
  }
  function renderBase() {
    var tabs = chip(B.view === 'list', 'bx-view', 'list', 'Список') + chip(B.view === 'send', 'bx-view', 'send', 'Рассылка') + (S.admin ? chip(B.view === 'import', 'bx-view', 'import', 'Загрузка') : '');
    return '<div class="h1">Клиентская база</div><div class="row-flex">' + tabs + '</div>' + (B.view === 'send' ? sendingHTML() : B.view === 'import' && S.admin ? importHTML() : listHTML());
  }

  /* ---------- «ИИ-менеджер» ---------- */
  var KINDS = [['', 'не выбран'], ['thing', 'Вещь для дома'], ['cosmetic', 'Косметика'], ['supplement', 'БАД']];
  async function loadAgent() {
    try {
      B.agent = await api('GET', '/api/agent'); B.err = '';
      if (B.core === null) B.core = B.agent.core;
      if (B.fee === null) B.fee = String(B.agent.courierFee);
    } catch (e) { if (e.status === 401) return; B.err = e.message; }
    paint();
  }
  function cardState(p) {
    if (!B.cards[p.id]) {
      B.cards[p.id] = { agentOk: p.agentOk, kind: p.kind, composition: p.composition, card: p.card, first: p.first || '', cross: p.cross || '', open: false,
        prices: p.prices.map(function (v) { return v.qty + ' = ' + v.price + (v.label ? ' ' + v.label : ''); }).join('\n') };
    }
    return B.cards[p.id];
  }
  function parsePrices(text) {
    return String(text).split('\n').map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var m = /^(\d+)\s*(?:шт\.?)?\s*[=:—-]\s*(\d{1,3}(?: \d{3})+|\d+)\s*(?:₸|тг)?(?:\s+(.*))?$/i.exec(l);
      if (!m) throw new Error('Цену пишите так: 2 = 17800 (строка «' + l + '»)');
      return { qty: Number(m[1]), price: Number(m[2].replace(/ /g, '')), label: m[3] || '' };
    });
  }
  /* ---------- photos and ready voice notes of the agent ---------- */
  var TOPICS = [['trust', 'Не мошенники: почему нам можно доверять'], ['post', 'Казпочта: предоплата, срок, трек-номер'], ['courier', 'Курьер по Алматы: оплата при получении']];
  var LANGS = [['ru', 'Русский'], ['kk', 'Казахский']];
  var MAX_PHOTOS = 4;
  function fileUrl(id) { return '/api/agent/files/' + encodeURIComponent(id); }
  function agentFiles(test) { return ((B.agent && B.agent.files) || []).filter(test); }
  function photosOf(productId) { return agentFiles(function (f) { return f.kind === 'photo' && String(f.productId) === String(productId); }); }
  function photosHTML(p) {
    var list = photosOf(p.id), busy = B.up === 'photo';
    var thumbs = list.map(function (f) {
      return '<div class="bx-photo"><img src="' + esc(fileUrl(f.id)) + '" alt="Фото товара" loading="lazy">' +
        '<button type="button" class="btn sm dng" data-act="bx-file-del" data-v="' + esc(f.id) + '" data-k="photo">Убрать</button></div>';
    }).join('');
    return '<div class="bx-block"><div class="fs14 muted">Фото товара (не больше ' + MAX_PHOTOS + '). Уходят, только если клиент попросил второй раз</div>' + (thumbs ? '<div class="bx-photos">' + thumbs + '</div>' : '') +
      (list.length < MAX_PHOTOS ? '<div><button type="button" class="btn" data-act="bx-photo-add" data-v="' + esc(p.id) + '"' + (B.up ? ' disabled' : '') + '>' + (busy ? 'Загружаем…' : 'Добавить фото') + '</button></div>' : '') + '</div>';
  }
  function slotHTML(topic, lang) {
    var key = topic + '-' + lang[0];
    var f = agentFiles(function (i) { return i.kind === 'voice' && i.topic === topic && i.lang === lang[0]; })[0];
    var btn = function (act, label, cls, off) { return '<button type="button" class="btn sm' + (cls || '') + '" data-act="' + act + '" data-v="' + key + '"' + (off ? ' disabled' : '') + '>' + label + '</button>'; };
    var player = f ? '<audio controls preload="none" src="' + esc(fileUrl(f.id)) + '"></audio>' : '';
    var R = B.rec && B.rec.key === key ? B.rec : null, body;
    if (R && R.mode === 'recording') {
      body = '<div class="row-flex"><span class="rec-dot" aria-hidden="true"></span><span>Идёт запись <b id="bx-rec-time">' + x.fmtSecs(R.secs) + '</b> из 2:00</span>' +
        btn('bx-rec-stop', 'Остановить', ' pri') + btn('bx-rec-cancel', 'Отмена') + '</div>';
    } else if (R) {
      body = '<audio controls preload="auto" src="' + esc(R.url) + '"></audio><div class="row-flex">' + btn('bx-rec-save', B.up === key ? 'Сохраняем…' : 'Сохранить', ' pri', B.up) +
        btn('bx-rec-cancel', 'Отмена', '', B.up) + '</div>';
    } else if (B.up === key) {
      body = player + '<div class="muted fs14">Загружаем…</div>';
    } else if (f && B.replace !== key) {
      body = player + '<div class="row-flex">' + btn('bx-voice-replace', 'Заменить') + '<button type="button" class="btn sm dng" data-act="bx-file-del" data-v="' + esc(f.id) + '" data-k="voice">Убрать</button></div>';
    } else {
      body = player + '<div class="row-flex">' + btn('bx-rec-start', 'Записать', '', B.up || B.rec) + btn('bx-voice-file', 'Загрузить файл', '', B.up) +
        (f ? btn('bx-voice-replace', 'Отмена') : '') + '</div>';
    }
    return '<div class="bx-slot"><div class="fs14 muted">' + lang[1] + (f ? '' : ' · ещё нет') + '</div>' + body + '</div>';
  }
  function voicesHTML() {
    return '<div class="card col12"><div class="fw6">Готовые голосовые</div><small class="muted">Запишите своим голосом один раз. Агент сам приложит подходящее голосовое к ответу. Лучше записывать прямо здесь: загруженный файл (mp3, m4a, wav) может прийти клиенту обычным аудиофайлом, а не голосовым.</small>' +
      TOPICS.map(function (t) {
        return '<div class="bx-topic"><div class="fw6 fs14">' + t[1] + '</div><div class="bx-slots">' + LANGS.map(function (l) { return slotHTML(t[0], l); }).join('') + '</div></div>';
      }).join('') + '</div>';
  }
  // A file dialog on an input outside the page: a repaint of the page cannot lose the chosen file.
  function pickFile(accept, multiple, done) {
    var old = document.getElementById('bx-pick'); if (old) old.remove();
    var el = document.createElement('input');
    el.type = 'file'; el.id = 'bx-pick'; el.accept = accept; el.multiple = multiple; el.className = 'hide';
    el.addEventListener('change', function () { var list = Array.prototype.slice.call(el.files || []); el.remove(); if (list.length) done(list); });
    document.body.appendChild(el);
    el.click();
  }
  async function addPhotos(productId, list) {
    if (B.up) return;
    var room = MAX_PHOTOS - photosOf(productId).length;
    if (list.length > room) toast('Не больше ' + MAX_PHOTOS + ' фото: лишние не добавлены', 'err');
    B.up = 'photo'; paint();
    try {
      for (var i = 0; i < Math.min(room, list.length); i++) {
        var blob = await x.shrinkImage(list[i], 1280);
        await api('POST', '/api/agent/files', { kind: 'photo', productId: productId, topic: '', lang: '', data: await x.blobToDataUrl(blob), mime: blob.type, seconds: 0, waveform: '' });
      }
      toast('Фото добавлено', 'ok');
    } catch (e) { fail(e); }
    B.up = ''; await loadAgent();
  }
  // Same rules as a voice note in a chat: WebM is repacked to Ogg, duration and waveform are computed in the browser.
  async function saveVoice(key, blob) {
    if (B.up) return;
    if (blob.size > x.maxFileBytes) return toast('Запись больше 1,5 МБ: сделайте покороче', 'err');
    var at = key.split('-');
    B.up = key; paint();
    try {
      var w = window.Wave ? await window.Wave.analyseBlob(blob) : null;
      await api('POST', '/api/agent/files', { kind: 'voice', productId: '', topic: at[0], lang: at[1], data: await x.blobToDataUrl(blob), mime: blob.type,
        seconds: w ? w.seconds : 0, waveform: w ? window.Wave.toBase64(w.waveform) : '' });
      // the preview is dropped before the page is repainted, so no player is left on a revoked address
      if (B.rec && B.rec.blob === blob) recDrop();
      B.replace = ''; toast('Голосовое сохранено', 'ok'); B.up = '';
      await loadAgent();
    } catch (e) { B.up = ''; fail(e); paint(); }
  }
  var AUDIO_TYPES = { 'audio/ogg': 'audio/ogg', 'audio/opus': 'audio/ogg', 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/mp4': 'audio/mp4', 'audio/m4a': 'audio/mp4',
    'audio/x-m4a': 'audio/mp4', 'audio/aac': 'audio/aac', 'audio/wav': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/webm': 'audio/webm' };
  var AUDIO_EXT = { ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', webm: 'audio/webm' };
  async function uploadVoice(key, file) {
    var mime = AUDIO_TYPES[String(file.type || '').split(';')[0]] || AUDIO_EXT[String(file.name || '').split('.').pop().toLowerCase()];
    if (!mime) return toast('Нужен звуковой файл: mp3, m4a, ogg или wav', 'err');
    var blob = new Blob([file], { type: mime });
    try { if (window.OggMux) blob = await window.OggMux.toOggBlob(blob); } catch (e) { /* send as it is */ }
    await saveVoice(key, blob);
  }
  function recDrop() {
    var R = B.rec;
    if (!R) return;
    B.rec = null;
    if (R.handle) R.handle.cancel();
    if (R.url) URL.revokeObjectURL(R.url);
  }
  async function recBegin(key) {
    if (B.rec) return;
    var R = B.rec = { key: key, mode: 'recording', secs: 0, handle: null, url: '', blob: null };
    var handle = await x.startRecorder(function (secs) {
      if (S.tab !== 'bot') { if (B.rec === R) recDrop(); return; }   // left the page: stop listening
      R.secs = secs;
      var el = document.getElementById('bx-rec-time'); if (el) el.textContent = x.fmtSecs(secs);
    }, function (blob) {
      if (B.rec !== R) return;
      if (!blob) { B.rec = null; toast('Запись получилась пустой', 'err'); }
      else { R.blob = blob; R.url = URL.createObjectURL(blob); R.mode = 'preview'; }
      paint();
    });
    if (B.rec !== R) { if (handle) handle.cancel(); return; }
    if (!handle) { B.rec = null; return; }
    R.handle = handle; paint();
  }

  function agentHTML() {
    var a = B.agent;
    if (B.err) return '<div class="notice">Не загрузилось: ' + esc(B.err) + '</div>';
    if (!a) return '<div class="empty">Загружаем…</div>';
    var t = a.today;
    var k = [['Предложил ответов', t.drafts], ['Отправлено без правок', t.sent], ['Исправлено', t.edited], ['Не пригодились', t.dismissed], ['Отправил сам', t.auto], ['Позвал человека', t.handoffs], ['Ошибки', t.errors]];
    var modes = chip(a.mode === 'off', 'bx-mode', 'off', 'Выключен') + chip(a.mode === 'draft', 'bx-mode', 'draft', 'Предлагает ответы') + chip(a.mode === 'auto', 'bx-mode', 'auto', 'Отвечает сам');
    var scopes = chip(a.scope === 'base', 'bx-scope', 'base', 'Только тем, кому писали из базы') + chip(a.scope === 'all', 'bx-scope', 'all', 'Всем чатам');
    var goods = a.products.map(function (p) {
      var c = cardState(p);
      var head = '<div class="row-flex"><b>' + esc(p.name) + '</b>' + (p.agentOk ? '<span class="badge bx-tag s-paid">агент предлагает</span>' : '<span class="badge bx-tag s-done">агент не предлагает</span>') +
        '<button type="button" class="lnk" data-act="bx-card-open" data-v="' + p.id + '">' + (c.open ? 'Свернуть' : 'Настроить') + '</button></div>';
      if (!c.open) return '<div class="post-row"><div>' + head + '</div></div>';
      return '<div class="post-row"><div class="col12 bx-main">' + head + (p.problem ? '<div class="notice">' + esc(p.problem) + '</div>' : '') +
        select('cards.' + p.id + '.kind', c.kind, KINDS, 'Тип товара') +
        '<div class="fld"><label>Первое сообщение клиенту из рекламы<textarea class="ta90" maxlength="1500" data-bx="cards.' + p.id + '.first">' + esc(c.first) + '</textarea></label>' +
        '<small class="muted">Описание, цена и вопрос «Из какого вы города?». Уходит сразу, без ИИ и без фото.</small></div>' + photosHTML(p) + area('cards.' + p.id + '.composition', c.composition, 'Состав (для косметики и БАДов обязательно)') +
        area('cards.' + p.id + '.card', c.card, 'Карточка: что это, доставка, что можно обещать', 'Только проверенные факты') +
        area('cards.' + p.id + '.prices', c.prices, 'Цены, по строке: количество = сумма', '1 = 9900\n2 = 17800') +
        area('cards.' + p.id + '.cross', c.cross, 'Что предложить после заказа (один раз, вместе с «Заказ принят»)', 'Можно оставить пустым') +
        '<label class="row-flex"><input type="checkbox" data-bx="cards.' + p.id + '.agentOk"' + (c.agentOk ? ' checked' : '') + '> Агент может предлагать этот товар</label>' +
        '<div><button type="button" class="btn pri" data-act="bx-card-save" data-v="' + p.id + '">Сохранить</button></div></div></div>';
    }).join('') || '<div class="muted">Сначала добавьте товар в разделе «Склад».</div>';
    var T = B.test;
    var talk = T.msgs.map(function (m) {
      return '<div class="bx-msg' + (m.role === 'client' ? '' : ' us') + '">' + esc(m.text || '—') +
        (m.action === 'handoff' ? '<div class="notice">Нужен человек: ' + esc(m.reason) + '</div>' : '') + filesNote(m.files) + '</div>';
    }).join('');
    return (a.quotaOut ? '<div class="notice">Лимит ИИ на сегодня закончился.</div>' : '') +
      (a.payLink ? '' : '<div class="notice">Нет ссылки на оплату: добавьте её в Настройках, иначе агент будет звать человека.</div>') +
      '<div class="card col12"><div class="fw6">Что делает агент</div><div class="row-flex">' + modes + '</div><div class="fw6">Кому отвечает</div><div class="row-flex">' + scopes + '</div>' +
      '<div class="fw6">Напоминать тем, кто замолчал</div><div class="row-flex">' + chip(!!a.followups, 'bx-followups', '1', 'Включено') + chip(!a.followups, 'bx-followups', '0', 'Выключено') + '</div>' +
      '<small class="muted">Через 30 минут, 4 часа, сутки и трое суток, только с 10:00 до 21:00. Если клиент назвал день, напомнит в этот день обязательно, даже когда напоминания выключены.</small>' +
      input('fee', B.fee, 'Доставка курьером по Алматы, ₸', ' inputmode="numeric"') + '<div><button type="button" class="btn" data-act="bx-fee">Сохранить доставку</button></div></div>' +
      notifyHTML(a.notify) +
      '<div class="fw6">Сегодня</div><div class="kpis">' + k.map(function (v, i) { return '<div class="card kpi kc' + (i % 4 + 1) + '"><div class="k">' + v[0] + '</div><div class="v">' + v[1] + '</div></div>'; }).join('') + '</div>' +
      '<div class="card col12"><div class="fw6">Товары для агента</div>' + goods + '</div>' +
      voicesHTML() +
      '<div class="card col12"><div class="fw6">Как разговаривать и продавать</div>' + area('core', B.core || '', 'Текст для агента (пусто — короткий обычный)', a.defaultCore) +
      '<div><button type="button" class="btn pri" data-act="bx-core">Сохранить текст</button></div></div>' +
      '<div class="card col12"><div class="fw6">Проверить агента</div><small class="muted">Пишите как клиент. Никому ничего не отправляется.</small>' +
      select('test.product', T.product, [['', 'не выбран']].concat(a.products.filter(function (p) { return p.active; }).map(function (p) { return [p.name, p.name]; })), 'Товар из рекламы') + talk +
      input('test.text', T.text, 'Сообщение клиента') + '<div class="row-flex"><button type="button" class="btn pri" data-act="bx-test"' + (T.busy ? ' disabled' : '') + '>' + (T.busy ? 'Думает…' : 'Спросить') + '</button>' +
      '<button type="button" class="btn" data-act="bx-test-clear">Начать заново</button></div></div>';
  }
  // Notices in Telegram (bot «Диана») for chats that only a person may answer.
  function notifyHTML(n) {
    if (!n) return '';
    var T = B.tg;
    var h = '<div class="card col12"><div class="fw6">Оповещения менеджеру в Telegram</div>' +
      '<small class="muted">Про мази и Псодерм агент ничего не отвечает: в бот придёт оповещение, клиенту ответит менеджер.</small>' +
      (n.ready ? '<div class="row-flex"><span class="badge bx-tag s-paid">подключено</span> ' + esc(n.bot) + ' → ' + esc(n.chatName || n.chat) + '</div>'
        : '<div class="notice">' + (n.bot ? 'Бот ' + esc(n.bot) + ' подключён. Осталось выбрать группу.' : 'Оповещения не подключены: вставьте токен бота «Диана».') + '</div>') +
      (n.error ? '<div class="notice bad" role="alert">' + esc(n.error) + '</div>' : '') +
      input('tg.token', T.token, n.bot ? 'Новый токен (только если меняете бота)' : 'Токен бота').replace('type="text" autocomplete="off"', 'type="password" autocomplete="new-password"') +
      '<div><button type="button" class="btn' + (n.bot ? '' : ' pri') + '" data-act="bx-tg-token">Сохранить токен</button></div>';
    if (n.bot) {
      h += '<small class="muted">Напишите в группе менеджеров: /start' + esc(n.bot) + '. Потом нажмите «Найти группу».</small>' +
        '<div class="row-flex"><button type="button" class="btn' + (n.ready ? '' : ' pri') + '" data-act="bx-tg-find">Найти группу</button>' +
        (n.ready ? '<button type="button" class="btn" data-act="bx-tg-test">Отправить проверку</button>' : '') + '</div>';
      if (T.list) {
        h += T.list.length ? '<div class="row-flex">' + T.list.map(function (c) { return chip(c.id === n.chat, 'bx-tg-pick', c.id, esc(c.name)); }).join('') + '</div>'
          : '<div class="muted">Групп не видно. Напишите команду в группе ещё раз или впишите её номер.</div>';
      }
      h += input('tg.chat', T.chat, 'Или номер группы вручную') + '<div><button type="button" class="btn" data-act="bx-tg-chat">Сохранить номер группы</button></div>';
    }
    return h + '</div>';
  }
  async function tgCall(body, ok) {
    try { await api('POST', '/api/agent/notify', body); B.tg.token = ''; B.tg.chat = ''; toast(ok, 'ok'); await loadAgent(); } catch (e) { fail(e); }
  }
  function renderAgent() { return '<div class="h1">ИИ-менеджер</div>' + agentHTML(); }
  async function putAgent(body, ok) {
    try { await api('PUT', '/api/agent', body); toast(ok || 'Сохранено', 'ok'); await loadAgent(); } catch (e) { fail(e); }
  }

  /* ---------- the suggestion in a chat ---------- */
  // «+ фото» / «+ голосовое: …» under a reply that carries files.
  function filesNote(list) {
    var items = (list || []).map(function (f) { return '<span>+ ' + (f.kind === 'voice' ? 'голосовое' + (f.label ? ': ' + esc(f.label) : '') : 'фото') + '</span>'; }).join('');
    return items ? '<div class="bx-att">' + items + '</div>' : '';
  }
  function payHTML(pay) {
    if (!pay) return '';
    return '<div class="row-flex"><button type="button" class="btn pri" data-act="bx-paid"' + (B.paidBusy ? ' disabled' : '') + '>Оплата пришла: ' + esc(fmt(pay.sum)) + '</button>' +
      (pay.product ? '<small class="muted">' + esc(pay.product) + (pay.qty ? ', ' + esc(pay.qty) + ' шт.' : '') + '</small>' : '') + '</div>';
  }
  function draftHTML() {
    var th = S.chat && S.chat.thread;
    if (!th) return '';
    var d = th.draft;
    var ask = '<div class="row-flex"><button type="button" class="lnk" data-act="bx-suggest"' + (B.draftBusy ? ' disabled' : '') + '>' + (B.draftBusy ? 'Агент думает…' : 'Подсказать ответ') + '</button></div>';
    if (!d) return payHTML(th.pay) + ask;
    var human = d.action === 'handoff';
    var order = d.order && (d.order.product || d.order.address) ? '<button type="button" class="btn sm" data-act="bx-order">Оформить заказ</button>' : '';
    var title = human ? 'Нужен человек: ' + esc(d.reason || 'посмотрите чат') : d.kind === 'follow' ? 'Агент предлагает напомнить клиенту' : 'Агент предлагает ответ';
    return payHTML(th.pay) + '<div class="bx-draft' + (human ? ' warn' : '') + '"><div class="fw6">' + title + '</div>' +
      (d.text ? '<div class="bx-msg">' + esc(d.text) + '</div>' : '') + filesNote(d.files) + '<div class="row-flex">' +
      (d.text ? '<button type="button" class="btn pri sm" data-act="bx-draft-send">Отправить</button><button type="button" class="btn sm" data-act="bx-draft-edit">Изменить</button>' : '') +
      order + '<button type="button" class="btn sm" data-act="bx-draft-drop">Не надо</button></div></div>' + ask;
  }
  function paintDraft() { var el = document.getElementById('agent-draft'); if (el) el.innerHTML = draftHTML(); }
  async function draftCall(path, body) {
    var id = S.chat.openId;
    try {
      var r = await api('POST', path, body);
      if (S.chat.openId !== id) return;
      if (r.warning) toast(r.warning, 'err');
      S.chat.thread.draft = r.draft || null;
      paintDraft();
      x.refreshChat();
    } catch (e) { fail(e); }
  }

  /* ---------- actions ---------- */
  var actions = {
    'bx-view': function (t) { B.view = t.dataset.v; B.batch = null; B.form = null; B.err = ''; paint(); if (B.view === 'list') loadList(); if (B.view === 'send' || B.view === 'import') loadSending(); },
    'bx-page': function (t) { B.page = Math.max(0, B.page + Number(t.dataset.v)); B.sel = {}; loadList(); },
    'bx-chat': function (t) { x.openChat(Number(t.dataset.v)); },
    'bx-optout': async function (t) {
      try { await api('PATCH', '/api/base/' + t.dataset.v, { optOut: t.dataset.o !== '1' }); await loadList(); } catch (e) { fail(e); }
    },
    'bx-del': async function (t) {
      if (!window.confirm('Удалить этого клиента из базы?')) return;
      try { await api('DELETE', '/api/base/' + t.dataset.v); await loadList(); } catch (e) { fail(e); }
    },
    'bx-mark': async function (t) {
      var ids = Object.keys(B.sel).filter(function (k) { return B.sel[k]; }).map(Number);
      var yes = t.dataset.v === '1';
      if (!ids.length && !window.confirm('Отметить все найденные (' + B.list.found + ') как «' + (yes ? 'клиенты' : 'не клиенты') + '»?')) return;
      try {
        var r = await api('POST', '/api/base/mark', ids.length ? { ids: ids.slice(0, 90), client: yes } : { all: B.q, client: yes });
        B.sel = {}; toast('Отмечено: ' + r.changed, 'ok'); await loadList();
      } catch (e) { fail(e); }
    },
    'bx-parse': function () { if (B.imp.paste.trim()) setTable(files.parseDelimited(B.imp.paste), 'Вставленный текст'); else toast('Сначала вставьте строки', 'err'); },
    'bx-import': doImport,
    'bx-crm': fromCrm,
    'bx-size': function (t) { B.size = Number(t.dataset.v); paint(); },
    'bx-camp-new': function () { B.form = emptyForm(); x.loadProducts(); paint(); },
    'bx-camp-edit': function (t) {
      var c = B.send.campaigns.filter(function (i) { return String(i.id) === t.dataset.v; })[0];
      B.form = { id: c.id, name: c.name, productId: c.productId, t0: c.texts[0] || '', t1: c.texts[1] || '', t2: c.texts[2] || '',
        bought: c.filter.bought, product: c.filter.product, olderMonths: c.filter.olderMonths ? String(c.filter.olderMonths) : '', active: c.active, error: '' };
      paint();
    },
    'bx-camp-close': function () { B.form = null; paint(); },
    'bx-camp-save': async function () {
      var F = B.form;
      var body = { name: F.name, productId: F.productId, texts: [F.t0, F.t1, F.t2], filter: { bought: F.bought, product: F.product, olderMonths: Number(F.olderMonths) || 0 }, active: F.active };
      try {
        await api(F.id ? 'PATCH' : 'POST', '/api/base/campaigns' + (F.id ? '/' + F.id : ''), body);
        B.form = null; toast('Сохранено', 'ok'); await loadSending();
      } catch (e) { F.error = e.message; paint(); }
    },
    'bx-preview': async function (t) {
      try {
        B.batch = await api('POST', '/api/base/campaigns/' + t.dataset.v + '/preview', { numberId: Number(B.num) || 0, size: B.size });
        B.batch.campaignId = t.dataset.v; paint(); window.scrollTo(0, 0);
      } catch (e) { fail(e); }
    },
    'bx-drop': function (t) { B.batch.items.splice(Number(t.dataset.v), 1); paint(); },
    'bx-batch-close': function () { B.batch = null; paint(); },
    'bx-send': async function () {
      var b = B.batch;
      if (!b || B.sending) return;
      B.sending = true; paint();
      try {
        var r = await api('POST', '/api/base/campaigns/' + b.campaignId + '/send', { numberId: b.numberId, items: b.items.map(function (i) { return { clientId: i.clientId, variant: i.variant }; }) });
        B.batch = null;
        toast('В очереди: ' + r.queued + (r.skipped ? ', пропущено: ' + r.skipped : ''), 'ok');
        B.sending = false; await loadSending();
      } catch (e) { B.sending = false; fail(e); paint(); }
    },
    'bx-stop': async function () {
      try { var r = await api('POST', '/api/base/stop', {}); toast('Остановлено: ' + r.cancelled, 'ok'); await loadSending(); } catch (e) { fail(e); }
    },
    'bx-resume': async function (t) {
      try { await api('POST', '/api/base/resume', { numberId: Number(t.dataset.v) }); await loadSending(); } catch (e) { fail(e); }
    },
    'bx-mode': function (t) {
      var mode = t.dataset.v, body = { mode: mode };
      if (mode === 'auto' && B.agent.mode !== 'auto') {
        var word = window.prompt('Агент будет сам отправлять ответы клиентам. Чтобы включить, впишите слово АВТО');
        if (word === null) return;
        body.confirm = word;
      }
      putAgent(body);
    },
    'bx-tg-token': function () { if (B.tg.token) tgCall({ token: B.tg.token }, 'Бот подключён'); },
    'bx-tg-chat': function () { if (B.tg.chat) tgCall({ chat: B.tg.chat, chatName: '' }, 'Группа сохранена'); },
    'bx-tg-pick': function (t) {
      var c = (B.tg.list || []).filter(function (x) { return x.id === t.dataset.v; })[0];
      if (c) tgCall({ chat: c.id, chatName: c.name }, 'Группа выбрана');
    },
    'bx-tg-find': async function () { try { B.tg.list = (await api('POST', '/api/agent/notify/find', {})).chats; paint(); } catch (e) { fail(e); } },
    'bx-tg-test': async function () { try { await api('POST', '/api/agent/notify/test', {}); toast('Проверка отправлена в Telegram', 'ok'); } catch (e) { fail(e); } },
    'bx-scope': function (t) { putAgent({ scope: t.dataset.v }); },
    'bx-followups': function (t) { putAgent({ followups: t.dataset.v === '1' }); },
    'bx-photo-add': function (t) { var id = t.dataset.v; pickFile('image/*', true, function (list) { addPhotos(id, list); }); },
    'bx-voice-file': function (t) { var key = t.dataset.v; pickFile('.mp3,.m4a,.ogg,.opus,.wav,audio/*', false, function (list) { uploadVoice(key, list[0]); }); },
    'bx-voice-replace': function (t) { B.replace = B.replace === t.dataset.v ? '' : t.dataset.v; paint(); },
    'bx-file-del': async function (t) {
      if (!window.confirm(t.dataset.k === 'voice' ? 'Убрать это голосовое?' : 'Убрать это фото?')) return;
      try { await api('POST', '/api/agent/files/' + encodeURIComponent(t.dataset.v) + '/delete', {}); await loadAgent(); } catch (e) { fail(e); }
    },
    'bx-rec-start': function (t) { recBegin(t.dataset.v).catch(fail); },
    'bx-rec-stop': function () { if (B.rec && B.rec.handle) B.rec.handle.stop(); },
    'bx-rec-cancel': function () { recDrop(); paint(); },
    'bx-rec-save': function () { if (B.rec && B.rec.blob) saveVoice(B.rec.key, B.rec.blob); },
    'bx-fee': function () { putAgent({ courierFee: Number(String(B.fee).replace(/\s/g, '')) }); },
    'bx-core': function () { putAgent({ core: B.core || '' }); },
    'bx-card-open': function (t) { var c = B.cards[t.dataset.v]; c.open = !c.open; paint(); },
    'bx-card-save': async function (t) {
      var id = t.dataset.v, c = B.cards[id];
      try {
        await api('PATCH', '/api/agent/products/' + id, { agentOk: c.agentOk, kind: c.kind, composition: c.composition, card: c.card, first: c.first, cross: c.cross, prices: parsePrices(c.prices) });
        toast('Сохранено', 'ok'); delete B.cards[id]; await loadAgent();
      } catch (e) { fail(e); }
    },
    'bx-test': async function () {
      var T = B.test, text = T.text.trim();
      if (!text || T.busy) return;
      T.msgs.push({ role: 'client', text: text }); T.text = ''; T.busy = true; paint();
      try {
        var said = T.msgs.filter(function (m) { return m.text; }).map(function (m) { return { role: m.role, text: m.text }; });
        var r = await api('POST', '/api/agent/test', { messages: said, product: T.product });
        T.msgs.push({ role: 'us', text: r.reply, action: r.action, reason: r.reason, files: r.files });
      } catch (e) { fail(e); }
      T.busy = false; paint();
    },
    'bx-test-clear': function () { B.test = { msgs: [], text: '', product: B.test.product, busy: false }; paint(); },
    'bx-suggest': async function () {
      if (B.draftBusy || S.chat.openId == null) return;
      B.draftBusy = true; paintDraft();
      await draftCall('/api/chats/' + S.chat.openId + '/agent-suggest', {});
      B.draftBusy = false; paintDraft();
    },
    'bx-draft-send': function (t) { var d = S.chat.thread.draft; t.disabled = true; draftCall('/api/agent/drafts/' + d.id + '/send', {}); },
    'bx-draft-edit': function () {
      var d = S.chat.thread.draft, ta = document.getElementById('chat-reply');
      if (!ta) return;
      S.chat.agentEdit = { id: d.id, chat: S.chat.openId };
      S.chat.draft = d.text; ta.value = d.text; ta.focus();
    },
    'bx-draft-drop': function () { draftCall('/api/agent/drafts/' + S.chat.thread.draft.id + '/dismiss', {}); },
    'bx-order': function () { x.makeOrder(S.chat.thread.draft.order); },
    'bx-paid': async function () {
      var id = S.chat.openId, th = S.chat.thread;
      if (B.paidBusy || id == null || !th || !th.pay) return;
      if (!window.confirm('Отметить оплату ' + fmt(th.pay.sum) + ' и отправить клиенту сообщение «Оплату получили, спасибо»?')) return;
      B.paidBusy = true; paintDraft();
      try {
        var r = await api('POST', '/api/chats/' + id + '/agent-paid', {});
        if (r.warning) toast(r.warning, 'err'); else toast('Заказ №' + r.num + ' оплачен', 'ok');
        if (S.chat.openId === id && S.chat.thread) S.chat.thread.pay = null;
        x.refreshChat(); x.reloadOrders();
      } catch (e) { fail(e); }
      B.paidBusy = false; paintDraft();
    }
  };

  /* ---------- inputs ---------- */
  function setValue(path, value) {
    var parts = path.split('.'), obj = B;
    for (var i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
    if (obj) obj[parts[parts.length - 1]] = value;
  }
  var searchTimer = null;
  function onField(t, kind) {
    if (t.id === 'bx-file') { if (kind === 'change' && t.files && t.files[0]) readFile(t.files[0]); return; }
    if (t.dataset.bxsel) { B.sel[t.dataset.bxsel] = t.checked; return; }
    if (t.dataset.bxcol !== undefined) { if (kind === 'change') { B.imp.map.cols[Number(t.dataset.bxcol)] = t.value; B.imp.done = 0; B.imp.res = null; } return; }
    var path = t.dataset.bx;
    if (!path) return;
    setValue(path, t.type === 'checkbox' ? t.checked : t.value);
    if (path.indexOf('q.') === 0) {
      B.page = 0; B.sel = {};
      clearTimeout(searchTimer); searchTimer = setTimeout(loadList, path === 'q.q' ? 250 : 0);
    } else if (path === 'imp.mode' || path === 'imp.num') { B.imp.done = 0; B.imp.res = null; }
    else if (/^form\.(t\d|productId)$/.test(path)) {
      var texts = [B.form.t0, B.form.t1, B.form.t2].filter(function (s) { return s.trim(); });
      texts.forEach(function (s, i) { var el = document.getElementById('bx-ex' + i); if (el) el.textContent = exampleText(s); });
    }
  }
  document.addEventListener('input', function (e) { if (S.auth && e.target.dataset) onField(e.target, 'input'); });
  document.addEventListener('change', function (e) { if (S.auth && e.target.dataset) onField(e.target, 'change'); });

  return {
    actions: actions, renderBase: renderBase, renderAgent: renderAgent, draftHTML: draftHTML,
    reset: fresh,
    enter: function (tab) {
      if (tab === 'base') { x.loadProducts(); if (B.view === 'send') loadSending(); else loadList(); }
      if (tab === 'bot') { B.cards = {}; loadAgent(); }
    },
    // periodic refresh of the sending screen (queue and counters move by themselves)
    poll: function () { if (S.tab === 'base' && B.view === 'send' && !B.form && !B.batch) loadSending(); }
  };
};
})(typeof window !== 'undefined' ? window : globalThis);
