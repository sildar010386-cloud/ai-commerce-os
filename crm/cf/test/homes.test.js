// «Жильцы»: access, places, payments that never disappear, rent changes, the pasted list, the arithmetic of debts and the Excel file.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness.js');
const M = require('../public/homes.js');
const skip = H.skip;

test('homes: access, places, payments, rent change, moving out', { skip }, async () => {
  const h = await H.start();
  try {
    const a = h.admin, get = async (c = a) => (await c('GET', '/api/homes')).data;
    const login = async (email) => {
      const r = await h.mf.dispatchFetch(H.ORIGIN + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: H.ORIGIN }, body: JSON.stringify({ email, password: 'long-password-123' }) });
      const Cookie = r.headers.get('set-cookie').split(';')[0];
      return async (method, p, body) => { const x = await h.mf.dispatchFetch(H.ORIGIN + p, { method, headers: { 'Content-Type': 'application/json', Origin: H.ORIGIN, Cookie }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, data: await x.json() }; };
    };
    assert.equal((await a('POST', '/api/users', { email: 'w@b.kz', name: 'Помощник', password: 'long-password-123', homesOnly: true })).status, 201);
    const w = await login('w@b.kz');
    // the section is closed for shop managers; the homes login reaches nothing else
    assert.equal((await h.manager('GET', '/api/homes')).status, 403);
    assert.equal((await h.manager('POST', '/api/homes/flats', { name: '1', beds: 2 })).status, 403);
    assert.equal((await w('GET', '/api/homes')).status, 200);
    assert.equal((await w('GET', '/api/me')).data.user.homesOnly, true);
    for (const p of ['/api/orders', '/api/products', '/api/chats', '/api/chats?count=1', '/api/base', '/api/settings', '/api/content', '/api/finance', '/api/users', '/api/inquiries?from=2026-01-01&to=2026-01-02', '/api/ads/spend', '/api/agent', '/api/wa-numbers', '/api/homesX', '/api/media/1'])
      assert.equal((await w('GET', p)).status, 403, p);
    assert.equal((await w('POST', '/api/users', { email: 'z@b.kz', password: 'long-password-123' })).status, 403);

    assert.equal((await a('POST', '/api/homes/flats', { flats: [{ name: 'А-1', beds: 2 }, { name: 'А-2', beds: 1 }] })).status, 200);
    assert.equal((await a('POST', '/api/homes/flats', { name: 'а-1', beds: 2 })).status, 409);   // the same name in another case
    let d = await get();
    const f1 = d.flats.find((f) => f.name === 'А-1').id, f2 = d.flats.find((f) => f.name === 'А-2').id;
    const month = d.today.slice(0, 7), next = M.addMonth(month, 1);
    const add = (b) => w('POST', '/api/homes/people', { flatId: f1, name: 'Айдана', phone: '8 701 000 00 01', rent: 65000, deposit: 30000, firstMonth: month, firstSum: '20000', ...b });
    assert.equal((await add()).status, 200);
    assert.equal((await add({ phone: '123' })).status, 400);
    assert.equal((await add({ name: 'Мадина', phone: '' , firstSum: ''})).status, 200);
    const full = await add({ name: 'Лишняя' });
    assert.equal(full.status, 409); assert.match(full.data.error, /все заняты/);
    d = await get();
    const p = d.people.find((x) => x.name === 'Айдана');
    assert.equal(p.phone, '77010000001');
    assert.deepEqual(p.rents, [{ month, amount: 20000 }, { month: next, amount: 65000 }]);

    // a payment marked twice by two people at the same time counts once
    const pay = (c, seen, o = {}) => c('POST', `/api/homes/people/${p.id}/pay`, { month, amount: 20000, method: 'Kaspi', paidOn: d.today, seen, ...o });
    const two = await Promise.all([pay(a, 0), pay(w, 0)]);
    assert.deepEqual(two.map((x) => x.status).sort(), [200, 409]);
    assert.equal((await pay(a, 20000, { amount: 0 })).status, 400);
    assert.equal((await pay(a, 20000, { paidOn: '2099-01-01' })).status, 400);
    assert.equal((await pay(a, 20000, { month: '2027-13' })).status, 400);
    d = await get();
    assert.equal(d.payments.length, 1);
    // a cancelled payment stays with the reason and the name
    assert.equal((await w('POST', `/api/homes/payments/${d.payments[0].id}/cancel`, {})).status, 400);
    assert.equal((await w('POST', `/api/homes/payments/${d.payments[0].id}/cancel`, { note: 'ошиблась' })).status, 200);
    assert.equal((await w('POST', `/api/homes/payments/${d.payments[0].id}/cancel`, { note: 'ещё раз' })).status, 409);
    d = await get();
    assert.equal(d.payments[0].voidBy, 'Помощник'); assert.equal(d.payments[0].voidNote, 'ошиблась');
    assert.ok(d.log.some((l) => l.actor === 'Помощник' && /ОТМЕНА оплаты/.test(l.detail)));
    assert.equal((await a('DELETE', `/api/homes/people/${p.id}`, {})).status, 409);   // has payments: only «выехал»

    // the new rent starts from its month, the old months keep theirs
    assert.equal((await w('PATCH', `/api/homes/people/${p.id}`, { rent: 60000, rentFrom: M.addMonth(next, 1), contract: true })).status, 200);
    d = await get();
    assert.deepEqual(d.people.find((x) => x.id === p.id).rents.map((r) => r.amount), [20000, 65000, 60000]);
    assert.ok(d.log.some((l) => /65 000 ₸ → 60 000 ₸/.test(l.detail) && /договор подписан/.test(l.detail)));

    // moving to another flat needs a free place; moving out frees one and settles the deposit
    assert.equal((await w('PATCH', `/api/homes/people/${p.id}`, { flatId: f2 })).status, 200);
    assert.equal((await add({ flatId: f2, name: 'Третья' })).status, 409);
    assert.equal((await w('PATCH', `/api/homes/flats/${f2}`, { beds: 0 })).status, 400);
    assert.equal((await w('POST', `/api/homes/people/${p.id}/leave`, { leftOn: d.today, depositBack: 40000 })).status, 400);
    assert.equal((await w('POST', `/api/homes/people/${p.id}/leave`, { leftOn: d.today, depositBack: 10000, note: 'замок' })).status, 200);
    assert.equal((await add({ flatId: f2, name: 'Третья' })).status, 200);
    assert.equal((await w('POST', `/api/homes/people/${p.id}/back`, {})).status, 409);   // the place is taken again
    d = await get();
    assert.equal(d.people.find((x) => x.id === p.id).depositBack, 10000);
    assert.equal((await w('DELETE', `/api/homes/flats/${f1}`, {})).status, 403);

    // «nothing new» costs no reading; any change is noticed
    assert.equal((await a('GET', '/api/homes?rev=' + d.rev)).data.same, true);
    await a('PATCH', `/api/homes/flats/${f1}`, { note: 'ключ у охраны' });
    assert.ok((await a('GET', '/api/homes?rev=' + d.rev)).data.flats);
  } finally { await h.mf.dispose(); }
});

test('homes: a pasted list is taken whole or not at all, the example disappears without a trace', { skip }, async () => {
  const h = await H.start();
  try {
    const a = h.admin, get = async () => (await a('GET', '/api/homes')).data;
    assert.equal((await a('POST', '/api/homes/example', { month: '2027-01' })).status, 201);
    let d = await get();
    assert.equal(d.people.length, 5); assert.equal(d.flats.length, 3);
    assert.equal((await a('POST', '/api/homes/example', { month: '2027-01' })).status, 409);
    await a('POST', '/api/homes/flats', { name: 'Своя', beds: 3 });
    assert.equal((await a('DELETE', '/api/homes/example', {})).status, 200);
    d = await get();
    assert.deepEqual([d.people.length, d.payments.length, d.flats.map((f) => f.name)], [0, 0, ['Своя']]);

    const text = Array.from({ length: 36 }, (_, i) => `${1 + (i % 14)}; Жилец ${i + 1}; 8701${String(1000000 + i)}; 60 000; 30000; ${i % 3 ? 0 : 60000}`).join('\n');
    const r = M.parseList('квартира; имя; телефон; плата; депозит; оплатил\n' + text);
    assert.deepEqual([r.rows.length, r.bad.length], [36, 0]);
    const bad = await a('POST', '/api/homes/import', { month: '2027-01', rows: r.rows.concat({ flat: '1', name: '', rent: 1 }) });
    assert.equal(bad.status, 400); assert.match(bad.data.error, /Строка 37/);
    assert.equal((await get()).people.length, 0);
    const ok = await a('POST', '/api/homes/import', { month: '2027-01', rows: r.rows });
    assert.deepEqual([ok.status, ok.data.added, ok.data.flats], [201, 36, 14]);
    assert.equal((await a('POST', '/api/homes/import', { month: '2027-01', rows: r.rows })).status, 409);   // the same list again: no places
    d = await get();
    assert.ok(d.people.every((x) => x.movedIn === ''));
    const t = M.totals({ ...d, today: '2026-12-27' }, '2027-01');
    assert.deepEqual([t.due, t.got, t.left, t.old, t.debtors, t.beds, t.busy, t.deposit], [36 * 60000, 12 * 60000, 24 * 60000, 0, 24, 39, 36, 36 * 30000]);
    // places and a note from the list; the order of the list is kept
    const l = M.parseList('1-комн. 10; Яна; 8 701 000 00 11; 65000; 30000; 0; 3\n1-комн. 2; Ян; 8 701 000 00 12; 130000; 50000; ; 2; платит за двоих\n1-комн. 10; Аня; 8 701 000 00 13; 65000; 30000');
    assert.equal(l.bad.length, 0);
    assert.equal((await a('POST', '/api/homes/import', { month: '2027-01', rows: l.rows })).status, 201);
    d = await get();
    assert.deepEqual(['1-комн. 10', '1-комн. 2'].map((n) => d.flats.find((f) => f.name === n).beds), [3, 2]);
    assert.deepEqual(d.people.slice(-3).map((x) => [x.name, x.note]), [['Яна', ''], ['Ян', 'платит за двоих'], ['Аня', '']]);
  } finally { await h.mf.dispose(); }
});

test('homes: debts month by month', () => {
  const p = { id: 1, flatId: 1, movedIn: '2026-12-01', leftOn: '', rents: [{ month: '2026-12', amount: 65000 }, { month: '2027-01', amount: 60000 }] };
  const y = (month, amount, voidAt = '') => ({ personId: 1, month, amount, voidAt });
  const st = (list, m, today) => M.standing(p, list, m, today);
  assert.equal(st([], '2027-01', '2026-12-28').st, 'wait');
  assert.deepEqual([st([], '2027-01', '2026-12-28').left, st([], '2027-01', '2026-12-28').old], [60000, 65000]);
  assert.equal(st([y('2027-01', 60000)], '2027-01', '2027-01-05').st, 'paid');
  assert.equal(st([y('2027-01', 60000, 'x')], '2027-01', '2027-01-05').late, 4);          // a cancelled payment does not count
  assert.equal(st([y('2027-01', 40000)], '2027-01', '2027-01-01').st, 'part');            // the 1st itself is still in time
  // paid too much: the oldest debt first, then the next months
  assert.equal(st([y('2027-01', 125000)], '2027-01', '2027-01-05').old, 0);
  assert.equal(st([y('2026-12', 125000)], '2027-01', '2027-01-05').st, 'paid');
  assert.equal(st([y('2026-12', 65000), y('2027-01', 180000)], '2027-03', '2027-03-05').st, 'paid');
  assert.equal(st([y('2026-12', 65000), y('2027-01', 180000)], '2027-04', '2027-04-05').left, 60000);
  // after moving out nothing new is due, the old debt stays
  const gone = { ...p, leftOn: '2027-01-20' };
  const s = M.standing(gone, [y('2026-12', 65000)], '2027-03', '2027-03-05');
  assert.deepEqual([s.st, s.old], ['none', 60000]);
  assert.equal(M.openMonth('2026-12-27'), '2027-01'); assert.equal(M.openMonth('2027-01-10'), '2027-01');
  assert.equal(M.parseList('5; Аня; 12; 60000').bad.length, 1);
});

test('homes: the Excel file opens with the same reader the CRM uses', async () => {
  const d = {
    today: '2027-01-05', flats: [{ id: 1, name: 'А-1', beds: 3 }], log: [{ at: '2027-01-02T05:00:00.000Z', actor: 'Админ', detail: 'Заселён <&"' }],
    people: [{ id: 1, flatId: 1, name: 'Айдана & Ко', phone: '77010000001', deposit: 30000, depositBack: 0, contract: true, until: '2027-05-31', movedIn: '2027-01-02', leftOn: '', leftNote: '', parent: '', parentPhone: '', note: '', rents: [{ month: '2027-01', amount: 60000 }] }],
    payments: [{ id: 1, personId: 1, month: '2027-01', amount: 60000, method: 'Kaspi', paidOn: '2027-01-02', actor: 'Админ', at: '', voidAt: '' }]
  };
  const u8 = M.makeXlsx(M.book(d, '2027-01'));
  require('fs').writeFileSync(require('path').join(require('os').tmpdir(), 'homes-test.xlsx'), u8);
  const rows = await require('../public/clients.js').readXlsx(u8.buffer);
  assert.equal(rows[0][0], 'Квартира'); assert.equal(rows[1][1], 'Айдана & Ко'); assert.equal(rows[1][4], '60000'); assert.equal(rows[1][7], 'Оплачено');
});
