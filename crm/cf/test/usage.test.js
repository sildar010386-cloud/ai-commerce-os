// Daily use of the free plan (warning at 70 %) and the «anything new?» answers of the order and product lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, skip } = require('./harness.js');

test('limits and change counters', { skip }, async (t) => {
  const h = await start();
  t.after(() => h.mf.dispose());
  const limits = async (b) => { const r = await h.hook('/api/hooks/limits', b || {}); assert.equal(r.status, 200); return r.data; };
  const rev = async (who, p) => (await who('GET', p)).data.rev;

  await t.test('orders: same until something changes', async () => {
    const r1 = await rev(h.admin, '/api/orders');
    const same = await h.admin('GET', '/api/orders?rev=' + r1);
    assert.deepEqual(same.data, { rev: r1, same: true });
    const pid = 'steamer-t';
    assert.ok((await h.admin('POST', '/api/products', { id: pid, name: 'Отпариватель', price: 100, stock: 5 })).status < 300);
    const all = (await h.admin('GET', '/api/products')).data.products, prod = all[all.length - 1];
    const o = await h.admin('POST', '/api/orders', { name: 'Клиент', phone: '77015554433', productId: prod.id, qty: 1, sum: 100 });
    assert.equal(o.status, 201, JSON.stringify(o.data));
    const r2 = await h.admin('GET', '/api/orders?rev=' + r1);
    assert.equal(r2.data.orders.length > 0, true); assert.notEqual(r2.data.rev, r1);
    assert.equal((await h.admin('PATCH', '/api/orders/' + o.data.id, { city: 'Алматы' })).status, 200);
    const r3 = await h.admin('GET', '/api/orders?rev=' + r2.data.rev);
    assert.equal(r3.data.orders.find((x) => x.id === o.data.id).city, 'Алматы');
    assert.equal((await h.admin('DELETE', '/api/orders/' + o.data.id)).status, 200);
    assert.equal((await h.admin('GET', '/api/orders?rev=' + r3.data.rev)).data.orders.some((x) => x.id === o.data.id), false);
    const p1 = await rev(h.manager, '/api/products');
    assert.equal((await h.manager('GET', '/api/products?rev=' + p1)).data.same, true);
    assert.equal((await h.admin('PATCH', '/api/products/' + prod.id, { active: false })).status, 200);
    const left = (await h.manager('GET', '/api/products?rev=' + p1)).data.products;
    assert.equal(left.some((x) => x.id === prod.id), false);
  });

  await t.test('every request is counted; one warning per limit per day', async () => {
    assert.equal((await h.admin('POST', '/api/hooks/limits', {})).status, 401);
    await limits();
    const a = await h.one('SELECT * FROM usage');
    assert.ok(a.reads > 0 && a.writes > 0 && a.requests > 5, JSON.stringify(a));
    for (let i = 0; i < 10; i++) await h.admin('GET', '/api/orders');
    await limits();
    const b = await h.one('SELECT * FROM usage');
    assert.equal(b.requests - a.requests, 11); assert.ok(b.reads > a.reads);
    assert.deepEqual((await limits()).alert, []);
    await h.db.prepare('UPDATE usage SET reads = 3499000, requests = 69400').run();
    let r = await limits();
    assert.deepEqual([r.pct.reads, r.pct.requests, r.alert], [70, 69, ['reads']]);
    await limits({ sent: ['reads', 'nonsense'] });
    assert.deepEqual((await limits()).alert, []);
    await h.db.prepare('UPDATE usage SET requests = 90000').run();
    assert.deepEqual((await limits()).alert, ['requests']);
    await h.at(h.now() + 24 * 3600000);
    r = await limits();
    assert.deepEqual(r.alert, []); assert.ok(r.pct.reads < 5);
    assert.equal((await h.one('SELECT COUNT(*) AS n FROM usage')).n, 2);
  });
});
