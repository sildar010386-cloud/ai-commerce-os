/* Bikas CRM: «Жильцы». Plain JS, no build step. The first part is the arithmetic (who owes what) and the Excel writer: it works in
   the browser as window.HomesMath and in Node for the tests. The second is the screen that app.js creates with window.HomesUI(ctx). */
(function (root) {
'use strict';

/* ---------- months and money ---------- */
var MN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
function addMonth(m, n) { var y = +m.slice(0, 4), k = +m.slice(5) - 1 + n; y += Math.floor(k / 12); k = ((k % 12) + 12) % 12; return y + '-' + (k < 9 ? '0' : '') + (k + 1); }
function monthName(m) { return MN[+m.slice(5) - 1] + ' ' + m.slice(0, 4); }
function ruDay(d) { return d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : ''; }
// The rent is paid by the 1st for the coming month, so from the 25th the page opens on the next one.
function openMonth(today) { var m = today.slice(0, 7); return +today.slice(8) >= 25 ? addMonth(m, 1) : m; }
function rentOf(p, m) { var a = 0; p.rents.forEach(function (r) { if (r.month <= m) a = r.amount; }); return a; }
function firstMonth(p) { return p.rents.length ? p.rents[0].month : p.movedIn.slice(0, 7); }
// Months of one resident up to `upto`: what is due, what is paid. Money above the sum of a month closes the oldest debt first, then goes to the next months.
function account(p, payments, upto) {
  var paid = {}, last = upto, rows = [], carry = 0, first = firstMonth(p);
  payments.forEach(function (x) { if (x.personId === p.id && !x.voidAt) { paid[x.month] = (paid[x.month] || 0) + x.amount; if (x.month < first) first = x.month; } });
  if (p.leftOn && p.leftOn.slice(0, 7) < last) last = p.leftOn.slice(0, 7);
  for (var m = first; m <= last; m = addMonth(m, 1)) {
    var due = rentOf(p, m), got = (paid[m] || 0) + carry, r = { month: m, due: due, paid: paid[m] || 0, got: Math.min(due, got), left: Math.max(0, due - got) };
    carry = Math.max(0, got - due);
    for (var i = 0; i < rows.length && carry; i++) { var t = Math.min(carry, rows[i].left); rows[i].left -= t; rows[i].got += t; carry -= t; }
    rows.push(r);
  }
  return { rows: rows, ahead: carry };
}
// One resident on the page of month `m`: st = paid / part / wait (the 1st has not come) / late / none (does not pay for this month).
function standing(p, payments, m, today) {
  var a = account(p, payments, m), cur = null, old = 0;
  a.rows.forEach(function (r) { if (r.month === m) cur = r; else old += r.left; });
  if (!cur) return { st: 'none', due: 0, got: 0, left: 0, old: old, ahead: a.ahead, paid: 0, late: 0 };
  var late = cur.left > 0 && today > m + '-01' ? Math.round((Date.parse(today) - Date.parse(m + '-01')) / 864e5) : 0;
  return { st: !cur.left ? 'paid' : late ? 'late' : cur.got ? 'part' : 'wait', due: cur.due, got: cur.got, left: cur.left, old: old, ahead: a.ahead, paid: cur.paid, late: late };
}
// The four figures on top. Places are counted today; money for the month of the page.
function totals(d, m) {
  var t = { due: 0, got: 0, left: 0, old: 0, debtors: 0, beds: 0, busy: 0, deposit: 0 };
  d.flats.forEach(function (f) { t.beds += f.beds; });
  d.people.forEach(function (p) {
    var s = standing(p, d.payments, m, d.today);
    t.due += s.due; t.got += s.got; t.left += s.left; t.old += s.old;
    if (s.left + s.old > 0) t.debtors++;
    if (!p.leftOn) { t.busy++; t.deposit += p.deposit; }
  });
  return t;
}
// A pasted list: «квартира; имя; телефон; плата; депозит; оплачено; мест в квартире; заметка» (the last four may be left out). Tabs (Excel, Google Sheets), «;» or «|».
function parseList(text) {
  var rows = [], bad = [];
  String(text || '').split(/\r?\n/).forEach(function (line, i) {
    if (!line.trim()) return;
    var c = line.split(line.indexOf('\t') >= 0 ? '\t' : line.indexOf('|') >= 0 ? '|' : ';').map(function (x) { return x.trim(); });
    if (/^(кв|квартира|№)/i.test(c[0]) && /имя|фио/i.test(c[1] || '')) return;   // the heading line
    var sum = function (k) { return parseInt(String(c[k] || '').replace(/[^\d]/g, '') || '0', 10); };
    var phone = (c[2] || '').replace(/\D/g, '');
    if (c.length < 4 || !c[0] || !c[1] || !sum(3)) bad.push('Строка ' + (i + 1) + ': нужны квартира, имя, телефон и плата');
    else if (phone && phone.length !== 10 && phone.length !== 11) bad.push('Строка ' + (i + 1) + ': проверьте телефон');
    else rows.push({ flat: c[0], name: c[1], phone: c[2] || '', rent: sum(3), deposit: sum(4), paid: sum(5), beds: sum(6), note: c[7] || '' });
  });
  return { rows: rows, bad: bad };
}

// 77011112233 -> 8 701 111 22 33, the way it is written in a notebook.
function ruPhone(d) { return /^7\d{10}$/.test(d) ? '8 ' + d.slice(1, 4) + ' ' + d.slice(4, 7) + ' ' + d.slice(7, 9) + ' ' + d.slice(9) : d ? '+' + d : ''; }

/* ---------- Excel ---------- */
var CRC = null;
function crc32(u8) {
  if (!CRC) { CRC = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  var r = 0xFFFFFFFF; for (var i = 0; i < u8.length; i++) r = CRC[(r ^ u8[i]) & 255] ^ (r >>> 8);
  return (r ^ 0xFFFFFFFF) >>> 0;
}
function zip(files) {
  var enc = new TextEncoder(), parts = [], dir = [], at = 0;
  function rec(sig, list) { var b = new Uint8Array(4 + list.reduce(function (t, x) { return t + x[0]; }, 0)), v = new DataView(b.buffer), o = 4; v.setUint32(0, sig, true); list.forEach(function (x) { if (x[0] === 2) v.setUint16(o, x[1], true); else v.setUint32(o, x[1], true); o += x[0]; }); return b; }
  Object.keys(files).forEach(function (name) {
    var n = enc.encode(name), d = enc.encode(files[name]), c = crc32(d);
    var common = [[2, 0x0800], [2, 0], [2, 0], [2, 33], [4, c], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    var h = rec(0x04034b50, [[2, 20]].concat(common));
    dir.push(rec(0x02014b50, [[2, 20], [2, 20]].concat(common, [[2, 0], [2, 0], [2, 0], [4, 0], [4, at]])), n);
    parts.push(h, n, d); at += h.length + n.length + d.length;
  });
  var size = dir.reduce(function (t, x) { return t + x.length; }, 0), cnt = dir.length / 2;
  var all = parts.concat(dir, [rec(0x06054b50, [[2, 0], [2, 0], [2, cnt], [2, cnt], [4, size], [4, at], [2, 0]])]), out = new Uint8Array(all.reduce(function (t, x) { return t + x.length; }, 0)), o = 0;
  all.forEach(function (x) { out.set(x, o); o += x.length; });
  return out;
}
function xml(s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function col(i) { return (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26); }
// sheets = [{name, widths: [], rows: [[...]]}]; numbers stay numbers, the first row is bold.
function makeXlsx(sheets) {
  var H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/';
  var f = {};
  f['[Content_Types].xml'] = H + '<Types xmlns="' + P + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>';
  f['_rels/.rels'] = H + '<Relationships xmlns="' + P + 'relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  f['xl/workbook.xml'] = H + '<workbook xmlns="' + M + '" xmlns:r="' + R + '"><sheets>' + sheets.map(function (s, i) { return '<sheet name="' + xml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>';
  f['xl/_rels/workbook.xml.rels'] = H + '<Relationships xmlns="' + P + 'relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>';
  f['xl/styles.xml'] = H + '<styleSheet xmlns="' + M + '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" numFmtId="3" applyNumberFormat="1"/></cellXfs></styleSheet>';
  sheets.forEach(function (s, i) {
    f['xl/worksheets/sheet' + (i + 1) + '.xml'] = H + '<worksheet xmlns="' + M + '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
      s.widths.map(function (w, k) { return '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>' + s.rows.map(function (r, y) {
        return '<row r="' + (y + 1) + '">' + r.map(function (v, x) {
          var ref = col(x) + (y + 1);
          return typeof v === 'number' ? '<c r="' + ref + '" s="2"><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + (y ? '' : ' s="1"') + '><is><t xml:space="preserve">' + xml(v == null ? '' : v) + '</t></is></c>';
        }).join('') + '</row>';
      }).join('') + '</sheetData></worksheet>';
  });
  return zip(f);
}
function sortFlats(l) { return l.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ru', { numeric: true }); }); }
var ST = { paid: 'Оплачено', part: 'Частично', wait: 'Ждём оплату', late: 'Просрочено', none: '—' };
function book(d, m) {
  var flat = {}; d.flats.forEach(function (f) { flat[f.id] = f.name; });
  var who = {}; d.people.forEach(function (p) { who[p.id] = p; });
  var order = {}; sortFlats(d.flats).forEach(function (f, i) { order[f.id] = i; });
  var list = d.people.slice().sort(function (a, b) { return (a.leftOn ? 1 : 0) - (b.leftOn ? 1 : 0) || order[a.flatId] - order[b.flatId] || a.name.localeCompare(b.name, 'ru'); });
  return [
    { name: monthName(m), widths: [14, 28, 15, 11, 11, 11, 14, 14, 11, 12, 12, 12, 12, 24, 15, 30], rows: [['Квартира', 'Жилец', 'Телефон', 'Плата', 'Оплачено', 'Осталось', 'Старый долг', 'Состояние', 'Депозит', 'Возвращено', 'Договор', 'Договор до', 'Заселён', 'Родитель', 'Телефон родителя', 'Заметка']].concat(list.map(function (p) {
      var s = standing(p, d.payments, m, d.today);
      return [flat[p.flatId], p.name, p.phone, s.due, s.got, s.left, s.old, p.leftOn ? 'Выехал ' + ruDay(p.leftOn) : ST[s.st], p.deposit, p.depositBack, p.contract ? 'есть' : 'нет', ruDay(p.until), ruDay(p.movedIn), p.parent, p.parentPhone, [p.note, p.leftNote].filter(Boolean).join('. ')];
    })) },
    { name: 'Все оплаты', widths: [12, 14, 28, 16, 11, 14, 18, 40], rows: [['Дата', 'Квартира', 'Жилец', 'За месяц', 'Сумма', 'Как', 'Кто отметил', 'Отмена']].concat(d.payments.map(function (x) {
      var p = who[x.personId] || {};
      return [ruDay(x.paidOn), flat[p.flatId] || '', p.name || '', monthName(x.month), x.amount, x.method, x.actor, x.voidAt ? 'Отменил(а) ' + x.voidBy + ': ' + x.voidNote : ''];
    })) },
    { name: 'Журнал', widths: [18, 18, 90], rows: [['Когда', 'Кто', 'Что сделано']].concat(d.log.map(function (l) { return [when(l.at), l.actor, l.detail]; })) }
  ];
}
function when(at) { var t = new Date(Date.parse(at) + 5 * 36e5).toISOString(); return ruDay(t.slice(0, 10)) + ' ' + t.slice(11, 16); }

root.HomesMath = { addMonth: addMonth, monthName: monthName, openMonth: openMonth, rentOf: rentOf, account: account, standing: standing, totals: totals, parseList: parseList, makeXlsx: makeXlsx, book: book };

/* =================================================================================================================
   The screen. Fields carry data-hm="name": the value is kept in B.form, so a repaint never loses what was typed.
   ================================================================================================================= */
root.HomesUI = function (x) {
  var S = x.S, esc = x.esc, fmt = function (n) { return x.fmt(n).replace(/ /g, '\u00a0'); }, api = x.api, toast = x.toast, B;
  var X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  function fresh() { B = { d: null, at: 0, err: '', month: '', view: 'flats', q: '', panel: null, form: {}, busy: false }; }
  fresh();
  function paint() { if (S.tab === 'homes') x.doRender(true); drawPanel(); }
  async function load(ifNew) {
    try {
      var ask = ifNew && B.d && !B.err && Date.now() - B.at < 600000, d = await api('GET', '/api/homes' + (ask ? '?rev=' + B.d.rev : ''));
      if (d.same) return;
      B.d = d; B.at = Date.now(); B.err = '';
      if (!B.month) B.month = openMonth(d.today);
    } catch (e) { if (e.status === 401) return; B.err = e.message; }
    if (ifNew) { if (S.tab === 'homes') x.doRender(false); } else paint();
  }
  // Runs a change, then reads the section again. The open form stays when something is wrong.
  async function save(msg, method, path, body, next) {
    if (B.busy) return; B.busy = true; busyBtn();
    try { await api(method, '/api/homes' + path, body); }
    catch (e) { B.busy = false; busyBtn(); if (e.status !== 401) toast(e.message, 'err'); if (e.status === 409) load(true); return false; }
    B.busy = false; B.panel = next || null; B.form = {};
    await load(); toast(msg, 'ok'); return true;
  }
  function busyBtn() { document.querySelectorAll('#card-root .btn').forEach(function (b) { b.disabled = B.busy; }); }
  function person(id) { return B.d.people.filter(function (p) { return p.id === Number(id); })[0]; }
  function flat(id) { return B.d.flats.filter(function (f) { return f.id === Number(id); })[0] || { name: '—', beds: 0 }; }
  function fname(f) { return /^\d+$/.test(f.name) ? 'Кв. ' + f.name : f.name; }
  function living(fid) { return B.d.people.filter(function (p) { return p.flatId === fid && !p.leftOn; }); }
  function stand(p) { return standing(p, B.d.payments, B.month, B.d.today); }

  /* ---------- the list ---------- */
  var TONE = { paid: 's-paid', part: 's-pay', wait: 's-pay', late: 's-cancel', none: 's-done' };
  function row(p, withFlat, n) {
    var s = stand(p), tone = p.leftOn ? 's-done' : s.old ? 's-cancel' : TONE[s.st];
    var text = p.leftOn ? 'выехал ' + ruDay(p.leftOn) : s.st === 'none' ? 'платит с ' + monthName(firstMonth(p)).toLowerCase() : s.st === 'paid' ? 'оплачено ' + fmt(s.due) :
      s.st === 'part' ? 'осталось ' + fmt(s.left) + ' из ' + fmt(s.due) : s.st === 'late' ? 'просрочено ' + s.late + ' дн., ' + fmt(s.left) : 'ждём ' + fmt(s.left);
    if (s.old) text += ' + старый долг ' + fmt(s.old);
    var pay = (!p.leftOn && s.left > 0) || s.old > 0;
    return '<div class="hm-row ' + tone + '"><button type="button" class="hm-who" data-act="hm-open" data-id="' + p.id + '"><b>' + (n ? n + '. ' : '') + esc(p.name) + '</b>' + (p.phone ? '<span class="hm-tel">' + ruPhone(p.phone) + '</span>' : '<span class="hm-warn">нет телефона</span>') + '<span>' + (withFlat ? esc(fname(flat(p.flatId))) + ' · ' : '') + text + '</span>' +
      (p.contract || p.leftOn ? '' : '<span class="hm-warn">нет договора</span>') + '</button>' +
      (pay ? '<button type="button" class="btn pri sm" data-act="hm-pay" data-id="' + p.id + '">Оплатил</button>' : p.leftOn ? '' : s.st === 'paid' ? '<span class="hm-ok" aria-hidden="true">✓</span>' : '') + '</div>';
  }
  function kpi(cls, k, v, sub) { return '<div class="card kpi ' + cls + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><small>' + sub + '</small></div>'; }
  function chip(v, label) { return '<button type="button" class="chip' + (B.view === v ? ' on' : '') + '" data-act="hm-view" data-v="' + v + '">' + label + '</button>'; }
  function render() {
    if (!B.d) return B.err ? '<div class="notice">Не загрузилось: ' + esc(B.err) + '</div>' : '<div class="empty">Загружаем…</div>';
    var d = B.d, t = totals(d, B.month), h = '<div class="h1">Жильцы</div>' + (B.err ? '<div class="notice">Не обновилось: ' + esc(B.err) + '</div>' : '');
    if (!d.flats.length) return h + '<div class="card col12"><div class="fw6">Раздел пока пустой</div><div class="muted">Начните с квартир: добавьте их и число мест. Или вставьте готовый список жильцов, тогда квартиры появятся сами.</div>' +
      '<div class="row-flex"><button type="button" class="btn pri" data-act="hm-flats">Добавить квартиры</button><button type="button" class="btn" data-act="hm-list">Вставить список</button>' +
      (S.admin ? '<button type="button" class="btn" data-act="hm-example">Показать на примере</button>' : '') + '</div></div>';
    if (d.flats.some(function (f) { return f.example; })) h += '<div class="notice"><b>Это пример, люди выдуманные.</b> Попробуйте всё: отметьте оплату, откройте жильца, заселите нового.' +
      (S.admin ? '<div class="mt8"><button type="button" class="btn sm" data-act="hm-example-del">Убрать пример и начать</button></div>' : '') + '</div>';
    h += '<div class="hm-month"><button type="button" class="icon-btn" data-act="hm-month" data-v="-1" aria-label="Предыдущий месяц">‹</button><b>' + monthName(B.month) + '</b>' +
      '<button type="button" class="icon-btn" data-act="hm-month" data-v="1" aria-label="Следующий месяц">›</button></div>';
    h += '<div class="kpis hm-kpis">' + kpi('kc4', 'Получено', fmt(t.got), 'из ' + fmt(t.due)) + kpi('kc5', 'Осталось собрать', fmt(t.left + t.old), t.debtors ? t.debtors + ' чел.' + (t.old ? ', старый долг ' + fmt(t.old) : '') : 'все оплатили') +
      kpi('kc1', 'Занято мест', t.busy + ' из ' + t.beds, t.beds > t.busy ? 'свободно ' + (t.beds - t.busy) : 'свободных нет') + kpi('kc2', 'Депозиты', fmt(t.deposit), 'у живущих сейчас') + '</div>';
    var left = d.people.filter(function (p) { return p.leftOn; });
    h += '<div class="row-flex">' + chip('flats', 'По квартирам') + chip('debt', 'Не оплатили <b>' + t.debtors + '</b>') + chip('free', 'Свободно <b>' + Math.max(0, t.beds - t.busy) + '</b>') + (left.length ? chip('left', 'Выехали <b>' + left.length + '</b>') : '') + chip('log', 'Журнал') + '</div>';
    if (B.view !== 'log') h += '<div class="fld"><label class="sr" for="hm-q">Поиск</label><input id="hm-q" type="search" placeholder="Имя, телефон или квартира" autocomplete="off" value="' + esc(B.q) + '"></div>';
    h += '<div id="hm-body" class="col12">' + body() + '</div>';
    return h + '<div class="card col12"><div class="fw6">Управление</div><div class="row-flex"><button type="button" class="btn pri" data-act="hm-new">Заселить</button><button type="button" class="btn" data-act="hm-flats">Добавить квартиры</button>' +
      '<button type="button" class="btn" data-act="hm-list">Вставить список</button><button type="button" class="btn" data-act="hm-xlsx">Скачать Excel</button></div>' + (S.admin ? '<small>1 и 3 числа после 10:00 бот пришлёт владельцу, кто не оплатил и сколько. Жильцам ничего не отправляется.</small>' : '') + '</div>';
  }
  function body() {
    var d = B.d, q = B.q.trim().toLowerCase(), qd = q.replace(/\D/g, '');
    var hit = function (p) { return !q || p.name.toLowerCase().indexOf(q) >= 0 || (qd.length > 2 && p.phone.indexOf(qd.replace(/^8(?=\d{3})/, '7')) >= 0) || flat(p.flatId).name.toLowerCase().indexOf(q) >= 0; };
    var box = function (rows, none) { return rows.length ? '<div class="card hm-flat">' + rows.join('') + '</div>' : '<div class="card empty">' + none + '</div>'; };
    if (B.view === 'log') return box(d.log.map(function (l) { return '<div class="hm-log"><small>' + when(l.at) + ' · ' + esc(l.actor) + '</small><div>' + esc(l.detail) + '</div></div>'; }), 'Записей пока нет');
    if (B.view === 'left') return box(d.people.filter(function (p) { return p.leftOn && hit(p); }).sort(function (a, b) { return b.leftOn.localeCompare(a.leftOn); }).map(function (p) { return row(p, true); }), 'Никого не нашли');
    if (B.view === 'debt') return box(d.people.filter(function (p) { var s = stand(p); return s.left + s.old > 0 && hit(p); }).sort(function (a, b) { var x1 = stand(a), y1 = stand(b); return y1.left + y1.old - x1.left - x1.old || a.name.localeCompare(b.name, 'ru'); }).map(function (p) { return row(p, true); }), q ? 'Никого не нашли' : 'За этот месяц оплатили все');
    var out = sortFlats(d.flats).map(function (f) {
      var all = living(f.id), free = f.beds - all.length, list = all.filter(hit);
      if (B.view === 'free' && free <= 0) return '';
      if (q && !list.length && f.name.toLowerCase().indexOf(q) < 0) return '';
      return '<section class="card hm-flat"><div class="hm-fh"><b>' + esc(fname(f)) + '</b><span class="muted">' + all.length + ' из ' + f.beds + '</span><button type="button" class="lnk" data-act="hm-flat" data-id="' + f.id + '">Изменить</button></div>' +
        (f.note ? '<small class="hm-note">' + esc(f.note) + '</small>' : '') + list.map(function (p) { return row(p, false, all.indexOf(p) + 1); }).join('') +
        (free > 0 ? '<button type="button" class="hm-free" data-act="hm-new" data-id="' + f.id + '">+ Заселить <span>свободно мест: ' + free + '</span></button>' : '') + '</section>';
    }).join('');
    return out ? '<div class="hm-grid">' + out + '</div>' : '<div class="card empty">' + (B.view === 'free' ? 'Свободных мест нет' : 'Никого не нашли') + '</div>';
  }

  /* ---------- panels ---------- */
  function fld(k, label, type, extra) {
    var v = B.form[k];
    return '<div class="fld"><label for="hm-' + k + '">' + label + '</label><input id="hm-' + k + '" data-hm="' + k + '" type="' + (type || 'text') + '" autocomplete="off" value="' + esc(v == null ? '' : v) + '"' + (extra || '') + '></div>';
  }
  function sum(k, label, ph) { return fld(k, label, 'text', ' inputmode="numeric"' + (ph ? ' placeholder="' + ph + '"' : '')); }
  function sel(k, label, opts) {
    return '<div class="fld"><label for="hm-' + k + '">' + label + '</label><select id="hm-' + k + '" data-hm="' + k + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(B.form[k]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select></div>';
  }
  function chk(k, label) { return '<label class="chk"><input type="checkbox" data-hm="' + k + '"' + (B.form[k] ? ' checked' : '') + '> ' + label + '</label>'; }
  function months(from, n, mark) { var l = []; for (var i = 0; i < n; i++) { var m = addMonth(from, i); l.push([m, monthName(m) + (mark ? mark(m) : '')]); } return l; }
  function flatOpts(own) { return sortFlats(B.d.flats).map(function (f) { var n = f.beds - living(f.id).length; return { id: f.id, n: n, o: [f.id, fname(f) + (f.id === own ? ' (сейчас)' : ', свободно ' + n)] }; }).filter(function (z) { return z.n > 0 || z.id === own; }).map(function (z) { return z.o; }); }
  function foot(act, label) { return '<div class="row-flex"><button type="button" class="btn pri" data-act="' + act + '">' + label + '</button><button type="button" class="btn" data-act="hm-back">Назад</button></div>'; }
  function people() {
    return fld('name', 'Имя и фамилия *') + fld('phone', 'Телефон', 'tel') + '<div class="pair">' + sum('rent', 'Плата в месяц, ₸ *') + sum('deposit', 'Депозит, ₸') + '</div>';
  }
  function more() { return fld('parent', 'Родитель (имя)') + fld('parentPhone', 'Телефон родителя', 'tel') + fld('note', 'Заметка'); }
  function payForm(p) {
    var a = account(p, B.d.payments, addMonth(B.d.today.slice(0, 7), 12)), left = {}; a.rows.forEach(function (r) { left[r.month] = r; });
    var last = p.leftOn ? p.leftOn.slice(0, 7) : addMonth(B.d.today.slice(0, 7), 6), n = 1; while (addMonth(firstMonth(p), n - 1) < last && n < 60) n++;
    return '<div class="muted">' + esc(fname(flat(p.flatId))) + '</div>' + sel('month', 'За какой месяц', months(firstMonth(p), n, function (m) { return !left[m] ? '' : left[m].left ? ', осталось ' + fmt(left[m].left) : ', оплачено'; })) +
      sum('amount', 'Сумма, ₸') + sel('method', 'Как оплатил', B.d.methods.map(function (m) { return [m, m]; })) + fld('paidOn', 'Когда', 'date', ' max="' + B.d.today + '"') + foot('hm-pay-save', 'Записать оплату');
  }
  function card(p) {
    var s = stand(p), a = account(p, B.d.payments, p.leftOn ? p.leftOn.slice(0, 7) : B.month), debt = a.rows.reduce(function (t, r) { return t + r.left; }, 0);
    var pays = B.d.payments.filter(function (y) { return y.personId === p.id; }).reverse(), log = B.d.log.filter(function (l) { return l.personId === p.id; });
    var line = function (k, v) { return v ? '<div class="sum-line"><span class="muted">' + k + '</span><span>' + v + '</span></div>' : ''; };
    var tel = function (n) { return n ? '<a href="tel:+' + esc(n) + '">' + ruPhone(n) + '</a>' : ''; };
    var h = '<div class="muted">' + esc(fname(flat(p.flatId))) + (p.leftOn ? ' · выехал ' + ruDay(p.leftOn) : '') + '</div>' +
      '<div class="xblk ' + (debt ? s.late || s.old || p.leftOn ? 's-cancel' : 's-pay' : 's-paid') + '"><b>' + (debt ? 'Осталось оплатить: ' + fmt(debt) : 'Всё оплачено') + '</b>' + (a.ahead ? '<span>Оплачено вперёд: ' + fmt(a.ahead) + '</span>' : '') +
      a.rows.slice(-6).reverse().map(function (r) { return '<div class="sum-line"><span>' + monthName(r.month) + '</span><span>' + (r.left ? fmt(r.got) + ' из ' + fmt(r.due) : fmt(r.due) + ' ✓') + '</span></div>'; }).join('') + '</div>';
    h += '<div class="row-flex">' + (p.leftOn && !debt ? '' : '<button type="button" class="btn pri" data-act="hm-pay" data-id="' + p.id + '">Записать оплату</button>') +
      (p.phone ? '<a class="pill-wa" target="_blank" rel="noopener noreferrer" href="https://wa.me/' + esc(p.phone) + (debt ? '?text=' + encodeURIComponent(reminder(p, debt)) : '') + '">' + (debt ? 'Напомнить в WhatsApp' : 'WhatsApp') + '</a>' : '') + '</div>' +
      (p.phone && debt ? '<small>Откроется WhatsApp с готовым текстом. Отправляете вы сами.</small>' : '');
    h += '<div>' + line('Телефон', tel(p.phone)) + line('Плата в месяц', fmt(rentOf(p, B.month) || p.rents[p.rents.length - 1].amount)) + line('Депозит', fmt(p.deposit)) + (p.leftOn ? line('Возвращено', fmt(p.depositBack)) + line('Удержано', fmt(p.deposit - p.depositBack)) + line('Причина', esc(p.leftNote)) : '') +
      line('Договор', p.contract ? 'есть' + (p.until ? ', до ' + ruDay(p.until) : '') : '<b class="neg">нет</b>') + line('Заселён', ruDay(p.movedIn)) + line('Родитель', [esc(p.parent), tel(p.parentPhone)].filter(Boolean).join(', ')) + line('Заметка', esc(p.note)) + '</div>';
    h += '<div class="row-flex">' + (p.leftOn ? '<button type="button" class="btn" data-act="hm-return">Отменить выезд</button>' : '<button type="button" class="btn" data-act="hm-edit">Изменить</button><button type="button" class="btn dng" data-act="hm-leave">Выехал</button>') +
      (S.admin && !pays.length ? '<button type="button" class="btn dng" data-act="hm-drop">Удалить</button>' : '') + '</div>';
    h += '<div class="grp">Оплаты</div>' + (pays.length ? pays.map(function (y) {
      return '<div class="hm-pay' + (y.voidAt ? ' void' : '') + '"><div><b>' + fmt(y.amount) + '</b> за ' + monthName(y.month).toLowerCase() + '<small class="db">' + ruDay(y.paidOn) + ', ' + esc(y.method) + '. Отметил(а) ' + esc(y.actor) + '</small>' +
        (y.voidAt ? '<small class="db neg">Отменено: ' + esc(y.voidBy) + ', ' + when(y.voidAt) + '. ' + esc(y.voidNote) + '</small>' : '') + '</div>' + (y.voidAt ? '' : '<button type="button" class="lnk" data-act="hm-void" data-id="' + y.id + '">Отменить</button>') + '</div>';
    }).join('') : '<div class="muted fs14">Оплат пока нет</div>');
    return h + '<div class="grp">Что менялось</div><div class="hist">' + (log.length ? log.map(function (l) { return '<div>' + when(l.at) + ' · ' + esc(l.actor) + ': ' + esc(l.detail) + '</div>'; }).join('') : 'Записей нет') + '</div>';
  }
  // «Плата для всей квартиры». With `rent` (someone has just moved in) only those who pay another sum are ticked; the sum for a part of the first month is kept.
  function lastRent(p) { return p.rents[p.rents.length - 1].amount; }
  function openRent(f, rent, from, who) {
    var F = { rent: rent || '', from: from || openMonth(B.d.today) };
    living(f.id).forEach(function (p) { F['p' + p.id] = rent ? lastRent(p) !== rent : !partFirst(p) || firstMonth(p) < F.from; });
    open({ k: 'rent', flat: f.id, who: who || '' }, F);
  }
  function partFirst(p) { return p.rents.length > 1 && p.movedIn.slice(0, 7) === p.rents[0].month && p.rents[1].month === addMonth(p.rents[0].month, 1) ? p.rents[0].amount : 0; }
  function rentForm(P) {
    var f = flat(P.flat), l = living(f.id);
    return '<div class="muted">' + esc(fname(f)) + '</div>' + (P.who ? '<div class="notice">' + esc(P.who) + ' платит ' + fmt(Number(B.form.rent)) + '. Поставить такую же плату остальным?</div>' : '') +
      sum('rent', 'Новая плата с каждого, ₸ *') + sel('from', 'С какого месяца', months(addMonth(B.d.today.slice(0, 7), -4), 14)) +
      '<div class="grp">Кому</div>' + l.map(function (p) { return chk('p' + p.id, esc(p.name) + ': сейчас ' + fmt(lastRent(p)) + (partFirst(p) ? ', первый месяц ' + fmt(partFirst(p)) : '')); }).join('') +
      '<small>Прошлые месяцы не изменятся. Если кто-то уже заплатил больше, разница перейдёт на следующий месяц.</small>' + foot('hm-rent-save', 'Поставить плату');
  }
  function reminder(p, debt) { return 'Здравствуйте, ' + p.name.split(' ')[0] + '! Напоминаю об оплате за проживание: ' + fmt(debt) + ' (' + monthName(B.month).toLowerCase() + '). Если уже оплатили, пришлите, пожалуйста, чек. Спасибо!'; }
  function panelHTML() {
    var P = B.panel, p = P.id ? person(P.id) : null, F = B.form, t = '', h = '';
    if (P.k === 'card') { t = p.name; h = card(p); }
    else if (P.k === 'pay') { t = p.name; h = payForm(p); }
    else if (P.k === 'void') {
      var y = B.d.payments.filter(function (z) { return z.id === P.pay; })[0];
      t = 'Отменить оплату'; h = '<div>' + esc(p.name) + ': ' + fmt(y.amount) + ' за ' + monthName(y.month).toLowerCase() + '</div>' + fld('note', 'Почему отменяете *') + '<small>Запись не исчезнет: останется видно, кто отменил и почему.</small>' + foot('hm-void-save', 'Отменить оплату');
    }
    else if (P.k === 'new') {
      var o = flatOpts(); t = 'Заселить';
      h = !o.length ? '<div class="notice">Свободных мест нет. Добавьте квартиру или измените число мест.</div>' : sel('flatId', 'Квартира', o) + people() + fld('movedIn', 'Дата заселения', 'date') + sel('firstMonth', 'Платит с месяца', months(addMonth(B.d.today.slice(0, 7), -4), 9)) +
        sum('firstSum', 'За первый месяц другая сумма, ₸', 'если заехал не с начала месяца') + chk('contract', 'Договор подписан') + fld('until', 'Договор до', 'date') + more() + foot('hm-new-save', 'Заселить');
    }
    else if (P.k === 'edit') {
      t = 'Изменить'; var fm = firstMonth(p), from = fm > addMonth(B.d.today.slice(0, 7), -4) ? fm : addMonth(B.d.today.slice(0, 7), -4);
      h = sel('flatId', 'Квартира', flatOpts(p.flatId)) + people() + sel('rentFrom', 'Если меняете плату: с какого месяца', months(from, 14)) + fld('movedIn', 'Дата заселения', 'date') + chk('contract', 'Договор подписан') + fld('until', 'Договор до', 'date') + more() + foot('hm-edit-save', 'Сохранить');
    }
    else if (P.k === 'leave') {
      t = 'Выезд'; h = '<div>' + esc(p.name) + ', ' + esc(fname(flat(p.flatId))) + '</div>' + fld('leftOn', 'Дата выезда', 'date', ' max="' + B.d.today + '"') + sum('depositBack', 'Вернули депозита, ₸ (был ' + fmt(p.deposit) + ')') + fld('note', 'Причина или за что удержали') +
        '<small>Невозвращённая часть запишется как удержанная. Долг, если он есть, останется виден.</small>' + foot('hm-leave-save', 'Отметить выезд');
    }
    else if (P.k === 'flat') { t = 'Квартира'; h = fld('name', 'Номер или название') + sum('beds', 'Сколько мест') + fld('note', 'Заметка') + foot('hm-flat-save', 'Сохранить') + (living(P.flat).length ? '<div><button type="button" class="btn" data-act="hm-rent">Новая плата для всей квартиры</button></div>' : '') + (S.admin ? '<div><button type="button" class="btn dng" data-act="hm-flat-del">Удалить квартиру</button></div>' : ''); }
    else if (P.k === 'rent') { t = 'Плата для всей квартиры'; h = rentForm(P); }
    else if (P.k === 'flats') { t = 'Добавить квартиры'; h = fld('prefix', 'Название перед номером (необязательно)', 'text', ' placeholder="например: А-"') + '<div class="pair">' + sum('from', 'С номера') + sum('to', 'По номер') + '</div>' + sum('beds', 'Мест в каждой') + '<small>Одна квартира: одинаковый номер в обоих полях. Число мест потом можно изменить у каждой.</small>' + foot('hm-flats-save', 'Добавить'); }
    else if (P.k === 'list') {
      var r = parseList(F.text); t = 'Вставить список';
      h = '<div class="fs14">Каждый жилец на своей строке, через точку с запятой:<br><b>квартира; имя; телефон; плата; депозит; уже оплатил; мест в квартире; заметка</b><br><span class="muted">Пример: 5; Айдана Е.; 87010000000; 60000; 30000; 60000; 3</span></div><small>Последние четыре можно не писать. Новые квартиры создадутся сами. Всё потом можно изменить.</small>' + sel('month', 'Платят с месяца', months(addMonth(B.d.today.slice(0, 7), -4), 9)) +
        '<div class="fld"><label for="hm-text">Список</label><textarea id="hm-text" data-hm="text">' + esc(F.text || '') + '</textarea></div><div id="hm-check">' + listCheck(r) + '</div>' + foot('hm-list-save', 'Добавить всех');
    }
    return '<div class="cardwrap"><div class="panel" role="dialog" aria-modal="true" aria-label="' + esc(t) + '"><div class="ph"><div class="t">' + esc(t) + '</div><button type="button" class="icon-btn" data-act="hm-close" aria-label="Закрыть">' + X + '</button></div>' + h + '</div></div>';
  }
  function listCheck(r) {
    if (r.bad.length) return '<div class="notice">' + r.bad.slice(0, 5).map(esc).join('<br>') + '</div>';
    var fl = {}; r.rows.forEach(function (y) { fl[y.flat.toLowerCase()] = 1; });
    return r.rows.length ? '<div class="fs14">Жильцов: <b>' + r.rows.length + '</b>, квартир: <b>' + Object.keys(fl).length + '</b>, уже оплачено: <b>' + fmt(r.rows.reduce(function (s, y) { return s + y.paid; }, 0)) + '</b></div>' : '';
  }
  function drawPanel() {
    var el = document.getElementById('card-root'); if (!el) return;
    if (!B.panel || !B.d || (B.panel.id && !person(B.panel.id))) { if (el.querySelector('[data-act^="hm-"]')) el.innerHTML = ''; B.panel = null; return; }
    el.innerHTML = panelHTML();
  }
  function open(panel, form) { B.panel = panel; B.form = form || {}; drawPanel(); }
  function clean(v) { return String(v == null ? '' : v).replace(/[^\d]/g, ''); }
  function setPay(p, m) {
    var r = account(p, B.d.payments, m > B.month ? m : B.month).rows.filter(function (y) { return y.month === m; })[0];
    B.form.month = m; B.form.amount = r && r.left ? r.left : rentOf(p, m);
  }

  var actions = {
    'hm-month': function (t) { B.month = addMonth(B.month, Number(t.dataset.v)); paint(); },
    'hm-view': function (t) { B.view = t.dataset.v; paint(); },
    'hm-open': function (t) { open({ k: 'card', id: Number(t.dataset.id) }); },
    'hm-close': function () { open(null); },
    'hm-back': function () { var P = B.panel; open(P && P.id && P.k !== 'card' && !P.quick ? { k: 'card', id: P.id } : null); },
    'hm-pay': function (t) {
      var p = person(t.dataset.id), first = account(p, B.d.payments, addMonth(B.month, 12)).rows.filter(function (r) { return r.left > 0; })[0];
      var quick = !B.panel;
      B.panel = { k: 'pay', id: p.id, quick: quick }; B.form = { method: B.d.methods[0], paidOn: B.d.today };
      setPay(p, first ? first.month : p.leftOn ? p.leftOn.slice(0, 7) : B.month); drawPanel();
    },
    'hm-pay-save': function () {
      var P = B.panel, F = B.form, seen = B.d.payments.reduce(function (s, y) { return s + (y.personId === P.id && y.month === F.month && !y.voidAt ? y.amount : 0); }, 0);
      save('Оплата записана', 'POST', '/people/' + P.id + '/pay', { month: F.month, amount: clean(F.amount), method: F.method, paidOn: F.paidOn, seen: seen }, P.quick ? null : { k: 'card', id: P.id });
    },
    'hm-void': function (t) { open({ k: 'void', id: B.panel.id, pay: Number(t.dataset.id) }); },
    'hm-void-save': function () { save('Оплата отменена', 'POST', '/payments/' + B.panel.pay + '/cancel', { note: B.form.note }, { k: 'card', id: B.panel.id }); },
    'hm-new': function (t) {
      var o = flatOpts(), id = Number(t.dataset.id) || (o[0] && o[0][0]);
      open({ k: 'new' }, { flatId: id, rent: 60000, deposit: 30000, movedIn: B.d.today, firstMonth: openMonth(B.d.today) });
    },
    'hm-new-save': async function () {
      var F = B.form, b = Object.assign({}, F, { rent: clean(F.rent), deposit: clean(F.deposit) || 0, firstSum: clean(F.firstSum) }), rent = Number(b.rent), f = flat(F.flatId);
      if (!await save('Жилец заселён', 'POST', '/people', b) || B.panel || S.tab !== 'homes') return;
      if (rent && living(f.id).some(function (p) { return lastRent(p) !== rent; })) openRent(f, rent, b.firstSum ? addMonth(F.firstMonth, 1) : F.firstMonth, F.name);
    },
    'hm-rent': function () { openRent(flat(B.panel.flat)); },
    'hm-rent-save': function () {
      var F = B.form, ids = living(B.panel.flat).filter(function (p) { return F['p' + p.id]; }).map(function (p) { return p.id; });
      save('Плата изменена: ' + ids.length + ' чел.', 'POST', '/flats/' + B.panel.flat + '/rent', { rent: clean(F.rent), from: F.from, people: ids });
    },
    'hm-edit': function () {
      var p = person(B.panel.id), r = p.rents[p.rents.length - 1].amount;
      open({ k: 'edit', id: p.id }, { flatId: p.flatId, name: p.name, phone: ruPhone(p.phone), rent: r, rent0: r, rentFrom: openMonth(B.d.today) < firstMonth(p) ? firstMonth(p) : openMonth(B.d.today), deposit: p.deposit, movedIn: p.movedIn, contract: p.contract, until: p.until, parent: p.parent, parentPhone: ruPhone(p.parentPhone), note: p.note });
    },
    'hm-edit-save': function () {
      var F = B.form, b = { flatId: F.flatId, name: F.name, phone: F.phone, deposit: clean(F.deposit) || 0, movedIn: F.movedIn, contract: !!F.contract, until: F.until, parent: F.parent, parentPhone: F.parentPhone, note: F.note };
      if (Number(clean(F.rent)) !== F.rent0) { b.rent = clean(F.rent); b.rentFrom = F.rentFrom; }
      save('Сохранено', 'PATCH', '/people/' + B.panel.id, b, { k: 'card', id: B.panel.id });
    },
    'hm-leave': function () { open({ k: 'leave', id: B.panel.id }, { leftOn: B.d.today, depositBack: 0 }); },
    'hm-leave-save': function () { save('Выезд отмечен', 'POST', '/people/' + B.panel.id + '/leave', { leftOn: B.form.leftOn, depositBack: clean(B.form.depositBack) || 0, note: B.form.note }); },
    'hm-return': function () { if (root.confirm('Отменить выезд? Жилец снова займёт место.')) save('Выезд отменён', 'POST', '/people/' + B.panel.id + '/back', {}, B.panel); },
    'hm-drop': function () { if (root.confirm('Удалить жильца, внесённого по ошибке?')) save('Удалено', 'DELETE', '/people/' + B.panel.id, {}); },
    'hm-flat': function (t) { var f = flat(t.dataset.id); open({ k: 'flat', flat: f.id }, { name: f.name, beds: f.beds, note: f.note }); },
    'hm-flat-save': function () { save('Сохранено', 'PATCH', '/flats/' + B.panel.flat, { name: B.form.name, beds: clean(B.form.beds), note: B.form.note }); },
    'hm-flat-del': function () { if (root.confirm('Удалить квартиру?')) save('Квартира удалена', 'DELETE', '/flats/' + B.panel.flat, {}); },
    'hm-flats': function () { open({ k: 'flats' }, { from: 1, to: 1, beds: 3 }); },
    'hm-flats-save': function () {
      var F = B.form, a = Number(clean(F.from)), z = Number(clean(F.to)), l = [];
      if (!a || !z || z < a || z - a > 59) { toast('Проверьте номера: «с» не больше «по», до 60 квартир за раз', 'err'); return; }
      for (var i = a; i <= z; i++) l.push({ name: String(F.prefix || '').trim() + i, beds: clean(F.beds) });
      save(l.length > 1 ? 'Квартиры добавлены' : 'Квартира добавлена', 'POST', '/flats', { flats: l });
    },
    'hm-list': function () { open({ k: 'list' }, { month: openMonth(B.d.today), text: '' }); },
    'hm-list-save': function () {
      var r = parseList(B.form.text);
      if (r.bad.length || !r.rows.length) { toast(r.bad[0] || 'Список пустой', 'err'); return; }
      save('Добавлено жильцов: ' + r.rows.length, 'POST', '/import', { rows: r.rows, month: B.form.month });
    },
    'hm-example': function () { save('Пример готов', 'POST', '/example', { month: B.month }); },
    'hm-example-del': function () { if (root.confirm('Убрать пример? Удалятся только выдуманные квартиры и люди.')) save('Пример убран', 'DELETE', '/example', {}); },
    'hm-xlsx': function () {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([makeXlsx(book(B.d, B.month))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = 'zhiltsy-' + B.month + '.xlsx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    }
  };
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'hm-q') { B.q = t.value; var el = document.getElementById('hm-body'); if (el) el.innerHTML = body(); return; }
    var k = t.dataset && t.dataset.hm; if (!k || !B.panel) return;
    B.form[k] = t.type === 'checkbox' ? t.checked : t.value;
    if (k === 'text') { var c = document.getElementById('hm-check'); if (c) c.innerHTML = listCheck(parseList(t.value)); }
    if (k === 'month' && B.panel.k === 'pay') { setPay(person(B.panel.id), t.value); var am = document.getElementById('hm-amount'); if (am) am.value = B.form.amount; }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && B.panel) open(null); });
  return {
    render: render, actions: actions, reset: fresh,
    enter: function () { B.panel = null; load(true); },
    poll: function () { if (S.tab === 'homes' && !B.panel) load(true); },
    leave: function () { if (B.panel) open(null); }
  };
};
if (typeof module !== 'undefined' && module.exports) module.exports = root.HomesMath;
})(typeof window !== 'undefined' ? window : globalThis);
