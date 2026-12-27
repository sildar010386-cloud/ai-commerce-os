// The client base with two linked phones: every client is written to from the number they know, and a stop on one phone
// leaves the other one alone.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, skip, PHONE } = require('./harness');

const P2 = '77011119999', A = '77015550001', B = '77015550002', C = '77015550003';
let h, two, id1, id2, camp;
const poll2 = async () => (await two('GET', '/api/connector/outbox?ready=1')).data.items;
const open2 = () => two('POST', '/api/connector/state', { state: 'open', phone: P2, name: 'Bikas 2', version: '1' });

before(async () => {
  if (skip) return;
  h = await start();
  const key = await h.admin('POST', '/api/wa-server/key', { slot: 2 });
  assert.equal(key.status, 200);
  const token = key.data.script.match(/CONNECTOR_TOKEN=(\S+)/)[1];
  two = async (method, p, body) => {
    const r = await h.mf.dispatchFetch('http://crm.test' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await open2()).status, 200);
  id1 = (await h.one('SELECT id FROM wa_numbers WHERE phone = ?', PHONE)).id;
  id2 = (await h.one('SELECT id FROM wa_numbers WHERE phone = ?', P2)).id;
  await h.admin('POST', '/api/base/import', { numberId: id1, rows: [{ phone: A, name: 'Анна' }] });
  await h.admin('POST', '/api/base/import', { numberId: id2, rows: [{ phone: B, name: 'Бота' }] });
  await h.admin('POST', '/api/base/import', { rows: [{ phone: C, name: 'Сауле' }] });
  camp = (await h.admin('POST', '/api/base/campaigns', { name: 'Проба', texts: ['Здравствуйте, {имя}!'] })).data.id;
});
after(async () => { if (h) await h.mf.dispose(); });

const preview = async (numberId) => (await h.admin('POST', `/api/base/campaigns/${camp}/preview`, { numberId, size: 10 })).data;
const send = (numberId, items) => h.admin('POST', `/api/base/campaigns/${camp}/send`, { numberId, items: items.map((i) => ({ clientId: i.clientId, variant: i.variant })) });

test('each phone offers its own clients and those without a phone', { skip }, async () => {
  assert.deepEqual((await preview(id1)).items.map((i) => i.phone).sort(), [A, C]);
  assert.deepEqual((await preview(id2)).items.map((i) => i.phone).sort(), [B, C]);
});

test('a campaign finds clients by one word of the product', { skip }, async () => {
  await h.admin('POST', '/api/base/import', { rows: [{ phone: '77015550009', product: 'Ботокс-крем, 2 шт', name: 'Дана' }] });
  const id = (await h.admin('POST', '/api/base/campaigns', { name: 'Слово', texts: ['Здравствуйте!'], filter: { product: 'ботокс' } })).data.id;
  const r = await h.admin('POST', `/api/base/campaigns/${id}/preview`, { numberId: id1, size: 10 });
  assert.deepEqual(r.data.items.map((i) => i.phone), ['77015550009']);
  await h.db.prepare("DELETE FROM base_clients WHERE phone = '77015550009'").run();
});

test('a client of phone 2 cannot be sent from phone 1; each program gets only its own messages', { skip }, async () => {
  const p1 = await preview(id1), p2 = await preview(id2);
  assert.equal((await send(id1, p2.items.filter((i) => i.phone === B))).status, 409);
  assert.equal((await send(id1, p1.items)).data.queued, 2);
  assert.equal((await send(id2, p2.items)).data.queued, 1);          // Сауле is already in the batch of phone 1
  const got2 = await poll2(), got1 = await h.poll();
  assert.deepEqual(got2.map((i) => i.to), [B]);
  assert.equal(got1.length, 1);
  assert.ok([A, C].includes(got1[0].to));
  await h.ack(got1[0].id);
  await two('POST', '/api/connector/ack', { id: got2[0].id, ok: true, extMsgId: 'Y1' });
});

test('diagnostics count the chats of each phone', { skip }, async () => {
  const d = (await h.admin('GET', '/api/wa-server/diag')).data.diag;
  assert.deepEqual(d.phones.map((p) => [p.slot, p.phone, p.chats]), [[1, PHONE, 2], [2, P2, 1]]);
  assert.equal(d.contacts, 3);
});

test('a ban of phone 2 stops only phone 2', { skip }, async () => {
  assert.equal((await two('POST', '/api/connector/state', { state: 'banned', version: '1' })).status, 200);
  const s = (await h.admin('GET', '/api/base/sending')).data.numbers;
  assert.ok(s.find((n) => n.id === id2).stop);
  assert.equal(s.find((n) => n.id === id1).stop, null);
  assert.equal(s.find((n) => n.id === id1).queued, 1);
  await h.at(h.now() + 61000);
  assert.equal((await h.poll()).length, 1);
});
