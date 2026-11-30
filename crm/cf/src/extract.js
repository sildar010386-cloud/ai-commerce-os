// GENERATED from public/extract.js by scripts/sync-extract.js: do not edit by hand.
// Extracts full name / city / address / postal index from chat messages (see public/extract.js).
/*BODY-START*/
var MAX_MESSAGES = 30, MAX_ADDRESS = 200;
// Boundary-aware regex without lookbehind (old Safari): group 1 is the char before the match, the match proper starts at m.index + m[1].length.
function bound(src, flags) { return new RegExp('(^|[^\\p{L}\\p{N}])(?:' + src + ')(?![\\p{L}\\p{N}])', flags || 'iu'); }
function boundAll(src) { return bound(src, 'giu'); }
function cap(w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }
function titleCase(s) { return s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); }
function clean(s) { return String(s == null ? '' : s).replace(/[ ​-‏⁠﻿]/g, ' ').replace(/\r/g, '').trim(); }
function stripPhones(s) { return s.replace(/\+?\d[\d\s\-()]{6,}\d/g, ' '); }

/* ---------- cities ---------- */
// [canonical name, regex source over lowercase text with ё -> е, needs a capital letter (ambiguous common words)]
var CITIES = [
  ['Алматы', 'алматы|алмате|алма-ат[аыеу]|алма ат[аыеу]|almaty'],
  ['Астана', 'астан[аыеу]|нур-?\\s?султан[ае]?|нурсултан[ае]?|нұр-?сұлтан|astana'],
  ['Шымкент', 'шымкент[аеу]?|шимкент[аеу]?|чимкент[аеу]?|shymkent'],
  ['Караганда', 'караганд[аыеу]|қарағанды|karaganda'],
  ['Актобе', 'актобе|актюбинск[аеу]?|ақтөбе|aktobe'],
  ['Тараз', 'тараз[аеу]?|taraz'],
  ['Павлодар', 'павлодар[аеу]?|pavlodar'],
  ['Усть-Каменогорск', 'усть[- ]каменогорск[аеу]?|өскемен|оскемен|ускемен'],
  ['Семей', 'семей|семипалатинск[аеу]?', 1],
  ['Атырау', 'атырау|гурьев[аеу]?|atyrau'],
  ['Костанай', 'костанай[аеу]?|қостанай|kostanay'],
  ['Кызылорда', 'кызылорд[аыеу]|қызылорда'],
  ['Уральск', 'уральск[аеу]?|орал', 1],
  ['Петропавловск', 'петропавловск[аеу]?|петропавл'],
  ['Актау', 'актау|ақтау|aktau'],
  ['Темиртау', 'темиртау|теміртау'],
  ['Туркестан', 'туркестан[аеу]?|түркістан'],
  ['Кокшетау', 'кокшетау|көкшетау'],
  ['Талдыкорган', 'талдыкорган[аеу]?|талдықорған'],
  ['Экибастуз', 'экибастуз[аеу]?|екібастұз'],
  ['Жезказган', 'жезказган[аеу]?|жезқазған'],
  ['Балхаш', 'балхаш[еау]?'],
  ['Конаев', 'конаев|конаеве|қонаев'],
  ['Капшагай', 'капшагай[аеу]?|қапшағай'],
  ['Жанаозен', 'жанаозен[аеу]?|жаңаөзен'],
  ['Рудный', 'рудный|рудном|рудного', 1],
  ['Сатпаев', 'сатпаев|сатпаеве'],
  ['Каскелен', 'каскелен[аеу]?|қаскелең'],
  ['Есик', 'есик[аеу]?|иссык[аеу]?|есік'],
  ['Талгар', 'талгар[аеу]?|талғар'],
  ['Степногорск', 'степногорск[аеу]?'],
  ['Аксу', 'аксу', 1],
  ['Лисаковск', 'лисаковск[аеу]?'],
  ['Щучинск', 'щучинск[аеу]?'],
  ['Кентау', 'кентау'],
  ['Сарыагаш', 'сарыагаш[аеу]?'],
  ['Аркалык', 'аркалык[аеу]?'],
  ['Хромтау', 'хромтау'],
  ['Жаркент', 'жаркент[аеу]?'],
  ['Текели', 'текели'],
  ['Сарань', 'сарань|сарани'],
  ['Риддер', 'риддер[аеу]?'],
  ['Зыряновск', 'зыряновск[аеу]?'],
  ['Шахтинск', 'шахтинск[аеу]?'],
  ['Байконур', 'байконур[аеу]?'],
  ['Атбасар', 'атбасар[аеу]?'],
  ['Кульсары', 'кульсары']
].map(function (c) { return { name: c[0], re: boundAll(c[1]), ambiguous: !!c[2] }; });
var STREET_BEFORE = /^(?:ул|улица|пр|пр-т|пр-кт|проспект|мкр|микрорайон|пер|переулок|бульвар|б-р|им|имени|жк)$/i;

function normCity(s) { return String(s).toLowerCase().replace(/ё/g, 'е'); }
function dictCity(text) {
  var low = normCity(text), best = null;
  CITIES.forEach(function (c) {
    c.re.lastIndex = 0;
    var m;
    while ((m = c.re.exec(low))) {
      var at = m.index + m[1].length;
      if (c.ambiguous && !/\p{Lu}/u.test(text.charAt(at))) { c.re.lastIndex = at + 1; continue; }
      var pm = low.slice(0, at).match(/([\p{L}-]+)\.?\s*$/u);
      if (pm && STREET_BEFORE.test(pm[1])) { c.re.lastIndex = at + 1; continue; }
      if (!best || at < best.at) best = { name: c.name, at: at, len: m[0].length - m[1].length };
      break;
    }
  });
  return best;
}
var CITY_MARK = /(^|[^\p{L}\p{N}])(?:г|гор|город)\.?\s*(?=\S)/giu;
function findCity(text) {
  // 1. explicit «г. X» / «город X»
  var m;
  CITY_MARK.lastIndex = 0;
  while ((m = CITY_MARK.exec(text))) {
    var from = m.index + m[0].length, rest = text.slice(from, from + 40);
    var d = dictCity(rest);
    if (d && d.at === 0) return d.name;
    var w = rest.match(/^(\p{Lu}[\p{L}-]{2,})/u);
    if (w) return w[1];
  }
  // 2. «X қ.» / «X қаласы»
  m = text.match(/(^|[^\p{L}\p{N}])(\p{Lu}[\p{L}-]{2,})\s+(?:қ\.|қаласы|қала)(?![\p{L}\p{N}])/u);
  if (m) { var d2 = dictCity(m[2]); return d2 ? d2.name : m[2]; }
  // 3. known city
  var d3 = dictCity(text);
  if (d3) return d3.name;
  // 4. village / settlement
  m = text.match(/(^|[^\p{L}\p{N}])(?:с\.|село|пос\.|поселок|посёлок|аул|ауыл)\s*(\p{Lu}[\p{L}-]{2,})/u);
  return m ? m[2] : '';
}
function stripCities(s) {
  var low = normCity(s), out = s;
  CITIES.forEach(function (c) {
    c.re.lastIndex = 0;
    var m, cuts = [];
    while ((m = c.re.exec(low))) { cuts.push([m.index + m[1].length, m.index + m[0].length]); }
    cuts.reverse().forEach(function (k) { out = out.slice(0, k[0]) + ' ' + out.slice(k[1]); low = low.slice(0, k[0]) + ' ' + low.slice(k[1]); });
  });
  return out;
}

/* ---------- address ---------- */
var STRONG = bound('ул|улица|проспект|пр-т|пр-кт|просп|пр|мкр|мкр-н|микрорайон|пер|переулок|бульвар|б-р|көшесі|көше|шағын\\s*аудан\\p{L}*|ықшам\\s*аудан\\p{L}*|даңғылы|жк|трасса|шоссе|квартал|кв-л', 'iu');
var STRONG_G = boundAll('ул|улица|проспект|пр-т|пр-кт|просп|пр|мкр|мкр-н|микрорайон|пер|переулок|бульвар|б-р|көшесі|көше|шағын\\s*аудан\\p{L}*|ықшам\\s*аудан\\p{L}*|даңғылы|жк|трасса|шоссе|квартал|кв-л');
var WEAK = bound('(?:д|дом|кв|квартира|офис|оф|корпус|корп|подъезд|этаж|үй|пәтер)\\.?\\s*[№#]?\\s*\\d+|\\d+\\s*-?\\s*(?:үй|пәтер)', 'iu');
var REGION = /(^|[^\p{L}\p{N}])(\p{L}[\p{L}-]+)\s+(?:обл\.?|область|облысы|р-н|район|ауданы)(?![\p{L}\p{N}])/iu;
var VILLAGE = /(^|[^\p{L}\p{N}])(?:с\.|село|пос\.|поселок|посёлок|аул|ауыл)\s*\p{Lu}/iu;
function markerIndex(s) {
  var idx = -1;
  [STRONG, WEAK, REGION, VILLAGE].forEach(function (re) {
    var m = re.exec(s);
    if (m) { var at = m.index + m[1].length; if (idx < 0 || at < idx) idx = at; }
  });
  return idx;
}
function hasStrong(s) { return STRONG.test(s); }
// Splits a message into trimmed lines, each into comma pieces; sentences are split on «!», «?» and on a period after a long word.
function pieces(text) {
  var lines = text.replace(/(\p{L}{5,})\.\s+/gu, '$1\n').replace(/[!?]+\s*/g, '\n').split('\n');
  var out = [];
  lines.forEach(function (ln) {
    ln = ln.replace(/^\s*(?:\d{1,2}[.)]|[-•*–—])\s+/, '').trim();
    if (!ln) return;
    var ps = ln.split(/\s*[,;]\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
    out.push(ps);
  });
  return out;
}

/* ---------- names ---------- */
var STOP = {};
('добрый день вечер утро доброе доброго здравствуйте здравствуй привет салам салем сәлем сәлеметсіз рахмет спасибо пожалуйста ' +
 'хочу хотела хотел заказать заказ оформить купить нужен нужна нужно мне меня я и в на по для от это ваш ваша ваше как что где ' +
 'сколько стоит цена доставка доставьте адрес город телефон номер имя фио получатель индекс подскажите можно есть').split(' ').forEach(function (w) { STOP[w] = 1; });
var NOT_NAME = {};
('магазин машина картина витамин мужчина женщина отпариватель утюг казахстан россия москва заказ доставка цена нур султан').split(' ').forEach(function (w) { NOT_NAME[w] = 1; });
var SURNAME = /(?:ов|ова|ев|ева|ёв|ёва|ин|ина|ын|ына|ский|ская|цкий|цкая|ұлы|улы|қызы|кызы|оглы|ович|евич|ьич|овна|евна|ична|инична)$/;
var CYR_CAP = /^\p{Lu}\p{Ll}+(?:-\p{Lu}\p{Ll}+)?$/u;
var CYR = /^[\p{Script=Cyrillic}-]+$/u;
function isStop(w) { return !!STOP[w.toLowerCase()]; }
function tidyTokens(piece) {
  return piece.split(/\s+/).map(function (t) { return t.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''); }).filter(Boolean);
}
// Capitalised Cyrillic words that look like a person's name, '' otherwise.
function nameFromPiece(piece) {
  piece = stripCities(stripPhones(piece)).replace(/(^|[^\p{L}])(?:г|гор|город)\.?(?![\p{L}])/giu, ' ');
  if (/[\d@]/.test(piece)) return '';
  var tk = tidyTokens(piece);
  while (tk.length && isStop(tk[0])) tk.shift();
  while (tk.length && isStop(tk[tk.length - 1])) tk.pop();
  if (tk.length && tk.every(function (t) { return t === t.toUpperCase(); }) && tk.length >= 2) tk = tk.map(titleCase);
  if (tk.length < 2 || tk.length > 3) return '';
  if (!tk.every(function (t) { return CYR.test(t) && CYR_CAP.test(t) && !isStop(t) && !NOT_NAME[t.toLowerCase()]; })) return '';
  if (!tk.some(function (t) { return SURNAME.test(t.toLowerCase()); })) return '';
  return tk.join(' ');
}
var NAME_MARK = boundAll('фио(?:\\s+получателя)?|фамилия,?\\s+имя(?:,?\\s+отчество)?|имя|получатель|меня\\s+зовут|зовут\\s+меня|мо[её]\\s+имя|на\\s+имя');
function nameFromMarker(text) {
  var m;
  NAME_MARK.lastIndex = 0;
  while ((m = NAME_MARK.exec(text))) {
    var rest = text.slice(m.index + m[0].length).replace(/^[\s:=\-–—]+/, '');
    rest = stripPhones(rest.split(/[\n,;()!?]|\.(?:\s|$)/)[0]);
    var tk = tidyTokens(rest), out = [];
    for (var i = 0; i < tk.length && out.length < 3; i++) {
      var t = tk[i];
      if (!CYR.test(t) || isStop(t) || NOT_NAME[t.toLowerCase()]) break;
      var allCaps = t.length > 1 && t === t.toUpperCase();
      if (allCaps) t = titleCase(t);
      if (i === 0) t = cap(t);
      else if (!CYR_CAP.test(t) && !SURNAME.test(t.toLowerCase())) break;
      else t = cap(t);
      out.push(t);
    }
    if (out.length) return out.join(' ');
  }
  return '';
}

/* ---------- index ---------- */
var IDX = /(^|[^\d])((?:0[1-9]|1[0-6])\d{4})(?!\d)/g;
var CURRENCY = /^\s*(?:тг|тенге|₸|kzt|руб|р\b|т\b|тыс|сом|usd|\$|доллар|%|шт)/i;
var PRICE_HEAD = /(?:цена|сумм|стоим|итого|оплат|перевел|перевёл|скинул|предоплат|₸|тг|тенге|чек|тел|номер|whatsapp|ватсап|вацап|моб|иин|бин)[^\d]{0,12}$/i;
function findIndex(text) {
  var addrMsg = markerIndex(text) >= 0, m;
  IDX.lastIndex = 0;
  while ((m = IDX.exec(text))) {
    var start = m.index + m[1].length, end = start + 6;
    var head = text.slice(Math.max(0, start - 24), start), tail = text.slice(end, end + 12);
    var prev = text.charAt(start - 1), prev2 = text.charAt(start - 2), next = text.charAt(end);
    if (prev === '+' || prev === '-' || ((prev === '.' || prev === ',') && /\d/.test(prev2)) || ((next === '.' || next === ',') && /\d/.test(text.charAt(end + 1)))) continue;
    if (/(?:индекс|инд\.?|почтов\p{L}*|zip|postal|index)[^\d]{0,12}$/iu.test(head)) return m[2];
    if (CURRENCY.test(tail) || PRICE_HEAD.test(head)) continue;
    if (addrMsg) return m[2];
  }
  return '';
}

/* ---------- address line ---------- */
// «Адрес Ораза Исаева 25», «Мекенжай: …» — an explicit label: take what follows if it has a house number (2026-11-30).
var ADDR_LABEL = /(^|[^\p{L}])(?:адрес|адресс|адресім|мекен\s*-?\s*жай\w*)\s*[:\-–—]?\s*([^\n]+)/iu;
function addressOf(text, known) {
  var lm = ADDR_LABEL.exec(text);
  if (lm) {
    var v = stripPhones(lm[2]).replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.;-]+$/g, '').trim();
    if (/\d/.test(v) && v.length >= 4) return v.slice(0, MAX_ADDRESS);
  }
  var parts = [], prevAddr = false;
  pieces(text).forEach(function (line) {
    line.forEach(function (p) {
      p = stripPhones(p).replace(/\s+/g, ' ').trim();
      var at = markerIndex(p);
      if (at >= 0) {
        if (at > 0) {
          var lead = p.slice(0, at), rest = stripCities(lead).replace(/(^|[^\p{L}])(?:г|гор|город)\.?(?![\p{L}])/giu, ' ');
          rest = rest.replace(/[\s,.:;-]+/g, ' ').trim();
          if (known.fullName) known.fullName.split(' ').forEach(function (w) { rest = rest.split(w).join(' ').trim(); });
          var tk = tidyTokens(rest).filter(function (t) { return !isStop(t); });
          if (!tk.length || (nameFromPiece(lead) && !hasStrong(lead))) p = p.slice(at);
        }
        parts.push(p); prevAddr = true;
      } else if (prevAddr && /^\d{1,4}[\p{L}]?(?:\/\d{1,3})?$/u.test(p)) {
        parts.push(p);
      } else prevAddr = false;
    });
  });
  var s = parts.join(', ');
  if (s.length > MAX_ADDRESS) { var cut = s.lastIndexOf(', ', MAX_ADDRESS); s = s.slice(0, cut > 40 ? cut : MAX_ADDRESS); }
  return s.trim();
}

// messages: array of incoming text strings, NEWEST FIRST (the order of ORDER BY ts DESC). Only the first 30 are scanned.
// Each field comes from the newest message that has it (names: an explicit marker anywhere beats a bare name line).
// Returns {fullName, city, address, index}; every field is '' when nothing reliable was found. Never guesses.
function extractOrderFields(messages) {
  var msgs = (Array.isArray(messages) ? messages : []).slice(0, MAX_MESSAGES).map(clean).filter(Boolean);
  var res = { fullName: '', city: '', address: '', index: '' };
  var i;
  for (i = 0; i < msgs.length && !res.fullName; i++) res.fullName = nameFromMarker(msgs[i]);
  for (i = 0; i < msgs.length && !res.fullName; i++) {
    pieces(msgs[i]).some(function (line) {
      return line.some(function (p) {
        var at = markerIndex(p);
        res.fullName = nameFromPiece(at > 0 ? p.slice(0, at) : at === 0 ? '' : p);
        return !!res.fullName;
      });
    });
  }
  for (i = 0; i < msgs.length && !res.city; i++) res.city = findCity(msgs[i]);
  for (i = 0; i < msgs.length && !res.address; i++) res.address = addressOf(msgs[i], res);
  for (i = 0; i < msgs.length && !res.index; i++) res.index = findIndex(msgs[i]);
  return res;
}
/*BODY-END*/
export { extractOrderFields, findCity, findIndex };
