const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { issueCartLink, readCartLink } = require('../src/lib/cartLink.ts');
const { resolveCartDraft } = require('../src/lib/resolveCartDraft.ts');

const denied = promise => assert.rejects(promise, { message: 'Enlace no disponible' });

function fixture(role = 'cliente') {
  const account = { enabled: true, subject: role + ':demo_1', role };
  const approval = {
    seriesId: 'seleccion-1', revision: 1, requested: true, approved: true,
    recipient: account.subject, expiresAtMs: 2000,
    items: [{ sku: 'PRUEBA01', cantidad: 2, unitCents: 103 }],
  };
  const data = { now: 1000, calls: 0, current: new Map(), catalog: [{
    codigo_interno: 'PRUEBA01', item_nombre: 'Producto', modelo: 'A',
    precio_venta: 1.03, stock_real: 5, item_id: 1, subcategoria_id: 1, de_a_10: 0,
    currency: 'USD', authorized: true, enabled: true,
  }] };
  const deps = {
    now: () => data.now,
    resolveCartDraft,
    async loadCatalog(user, skus) {
      data.calls++;
      assert.equal(user.subject, account.subject);
      assert.deepEqual(skus, ['PRUEBA01']);
      return structuredClone(data.catalog);
    },
    repository: {
      async publishIfNewer(entry) {
        // Sin await entre comparación y escritura. Reserva sólo en este proceso.
        const key = JSON.stringify([entry.record.recipient, entry.seriesId]);
        if (data.current.get(key)?.revision >= entry.revision) return false;
        if ([...data.current.values()].some(e => e.digest === entry.digest)) return false;
        data.current.set(key, structuredClone(entry));
        return true;
      },
      async currentFor(digest, recipient) {
        const match = [...data.current.values()].find(e =>
          e.record.active && e.record.recipient === recipient && e.digest === digest);
        return match ? structuredClone(match) : null;
      },
    },
  };
  const issue = (patch = {}) => issueCartLink({ ...approval, ...patch }, account, deps);
  const read = (ref, user = account) => readCartLink(ref, user, deps);
  return { account, approval, data, deps, issue, read };
}

test('Sólo entrega la referencia aleatoria y guarda su hash y la selección original', async () => {
  const { issue, read, data, approval } = fixture();
  const ref = await issue();
  assert.match(ref, /^[A-Za-z0-9_-]{43}$/);
  const [entry] = data.current.values();
  assert.equal(entry.digest, createHash('sha256').update(ref).digest('hex'));
  assert.equal(JSON.stringify(entry).includes(ref), false);
  approval.items[0].cantidad = 4;
  const draft = await read(ref);
  assert.deepEqual(draft.items, [{ sku: 'PRUEBA01', cantidad: 2 }]);
  assert.deepEqual(Object.keys(draft).sort(), ['articulos', 'expiresAtMs', 'items']);
  assert.deepEqual(await read(ref), draft);
  assert.equal(data.calls, 3);
  assert.equal(data.current.size, 1);
});

test('Exige solicitud, aprobación, versión, destinatario y vigencia antes de emitir', async () => {
  const { issue, data } = fixture();
  for (const patch of [{ requested: false }, { approved: 1 }, { seriesId: '' }, { revision: 0 },
    { revision: 1.1 }, { recipient: 'cliente:otro' }, { expiresAtMs: 1000 }, { items: [] }]) {
    await denied(issue(patch));
  }
  assert.equal(data.calls, 0);
  data.catalog[0].precio_venta = 1.04;
  await denied(issue());
  assert.equal(data.current.size, 0);
  await denied(fixture('chatbot').issue());
});

test('Sólo resuelve para la sesión autorizada y no confunde roles del mismo ID', async () => {
  const { issue, read, account, data } = fixture('prospecto');
  const ref = await issue();
  for (const user of [null, { ...account, enabled: false }, { ...account, subject: 'prospecto:otro' },
    { ...account, subject: 'cliente:demo_1', role: 'cliente' },
    { ...account, subject: 'chatbot:demo_1', role: 'chatbot' }]) await denied(read(ref, user));
  for (const invalid of [null, {}, '', ref + 'x', ref.slice(1), 'a'.repeat(43)]) await denied(read(invalid));
  assert.equal(data.calls, 1);
  assert.equal((await read(ref)).items.length, 1);
  data.now = 2000;
  await denied(read(ref));
  assert.equal(data.calls, 2);
});

test('Revalida stock, precio y autorización en cada lectura', async () => {
  const { issue, read, data } = fixture();
  const ref = await issue();
  const current = data.catalog[0];
  for (const patch of [{ stock_real: 1 }, { precio_venta: 1.031 }, { authorized: false }]) {
    data.catalog[0] = { ...current, ...patch };
    await denied(read(ref));
  }
  assert.equal(data.calls, 4);
});

test('La revisión nueva revoca la anterior, sin tocar otras series ni reactivar reintentos', async () => {
  const { issue, read } = fixture();
  const old = await issue();
  const other = await issue({ seriesId: 'otra' });
  const [a, b] = await Promise.allSettled([issue({ revision: 2 }), issue({ revision: 2 })]);
  assert.deepEqual([a.status, b.status].sort(), ['fulfilled', 'rejected']);
  const latest = a.value || b.value;
  assert.notEqual(old, latest);
  await denied(issue());
  await denied(read(old));
  assert.equal((await read(latest)).items[0].cantidad, 2);
  assert.equal((await read(other)).items[0].cantidad, 2);
});

test('Descarta una revisión revocada mientras se consultaba el catálogo', async () => {
  const { issue, read, data, deps } = fixture();
  const ref = await issue();
  deps.loadCatalog = async () => {
    const [current] = data.current.values();
    current.record.active = false;
    return data.catalog;
  };
  await denied(read(ref));
  await denied(issue());
});

test('No filtra errores de repositorio ni devuelve enlaces si la escritura falló', async () => {
  const { issue, read, deps } = fixture();
  const ref = await issue();
  const fail = async () => { throw new Error('interno'); };
  deps.repository.publishIfNewer = fail;
  deps.repository.currentFor = fail;
  await denied(issue({ revision: 2 }));
  await denied(read(ref));
});
