const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveCartDraft } = require('../src/lib/resolveCartDraft.ts');

function fixture(count = 1, role = 'cliente') {
  const account = { subject: role + ':demo_1-X', enabled: true, role };
  const items = Array.from({ length: count }, (_, index) => ({
    sku: 'TEST' + String(index + 1).padStart(4, '0'), cantidad: 2, unitCents: 29 + index,
  }));
  const record = { recipient: account.subject, active: true, expiresAtMs: 2000, items };
  const catalog = items.map(({ sku, unitCents }, index) => ({
    codigo_interno: sku, modelo: 'M' + index, item_nombre: 'Prueba',
    item_id: index + 1, subcategoria_id: 5, stock_real: 10, de_a_10: 0,
    precio_venta: unitCents / 100, enabled: true, currency: 'USD', authorized: true,
    foto_portada: 'portada', foto1_url: 'foto', interno: 'privado',
  }));
  return { record, account, catalog, nowMs: 1000 };
}
function resolve({ record, account, catalog, nowMs }) {
  return resolveCartDraft(record, account, catalog, nowMs);
}
function reject(input) {
  assert.throws(() => resolve(input), { name: 'Error', message: 'Borrador no disponible' });
}

test('Entrega sólo la selección y los campos autorizados, incluso con 0.29 USD', () => {
  const input = fixture();
  const draft = resolve(input);
  assert.deepEqual(draft, {
    expiresAtMs: 2000,
    items: [{ sku: 'TEST0001', cantidad: 2 }],
    articulos: [{
      codigo_interno: 'TEST0001', modelo: 'M0', item_nombre: 'Prueba', item_id: 1,
      subcategoria_id: 5, stock_real: 10, de_a_10: 0, precio_venta: 0.29,
    }],
  });
  draft.items[0].cantidad = 5;
  draft.articulos[0].stock_real = 50;
  assert.deepEqual(input, fixture());
});

test('Acepta 20 SKU, reconstruye el orden original y no modifica las entradas', () => {
  const input = fixture(20, 'prospecto');
  input.catalog.reverse();
  const before = structuredClone(input);
  const draft = resolve(input);
  assert.equal(draft.items.length, 20);
  assert.deepEqual(draft.articulos.map(a => a.codigo_interno), input.record.items.map(i => i.sku));
  assert.deepEqual(input, before);
});

test('Rechaza usuarios inhabilitados, ajenos, de consulta o sin identificador válido', () => {
  reject(fixture(1, 'chatbot'));
  for (const subject of ['cliente:otro', 'prospecto:demo_1-X', 'cliente:', 'cliente:id:2',
    'cliente:1 ', 'cliente:a/b', 42, null]) {
    const input = fixture();
    input.account.subject = subject;
    if (subject !== 'cliente:otro') input.record.recipient = subject;
    reject(input);
  }
  for (const patch of [{ enabled: false }, { enabled: 1 }, { role: 'prospecto' }, { role: 'admin' }]) {
    const input = fixture();
    Object.assign(input.account, patch);
    reject(input);
  }
});

test('Rechaza borradores inactivos, vencidos o con reloj inválido', () => {
  for (const patch of [{ active: false }, { active: 'true' }, { expiresAtMs: 1000 },
    { expiresAtMs: 999 }, { expiresAtMs: 1100.1 }, { expiresAtMs: '2000' }]) {
    const input = fixture();
    Object.assign(input.record, patch);
    reject(input);
  }
  for (const nowMs of [null, NaN, -1, 1.5, Infinity]) reject({ ...fixture(), nowMs });
});

test('Rechaza entradas incompletas y campos no previstos en la selección', () => {
  for (const key of ['account', 'record', 'catalog']) {
    for (const value of [null, undefined, 0, {}, '']) reject({ ...fixture(), [key]: value });
  }
  for (const key of ['active', 'recipient', 'expiresAtMs', 'items']) {
    const input = fixture();
    delete input.record[key];
    reject(input);
  }
  const input = fixture();
  input.record.items[0].precio_venta = 1;
  reject(input);
});

test('Rechaza selecciones vacías, excedidas, duplicadas o con referencias desconocidas', () => {
  reject(fixture(0));
  reject(fixture(21));
  for (const mutate of [
    x => x.catalog.pop(),
    x => x.catalog.push({ ...x.catalog[0] }),
    x => x.catalog[1].codigo_interno = x.catalog[0].codigo_interno,
    x => x.record.items[1].sku = x.record.items[0].sku,
    x => x.record.items[1].sku = 'DESCONOCIDO',
    x => x.record.items[1].sku = x.catalog[1].codigo_interno = 'SKU inválido',
  ]) {
    const input = fixture(2);
    mutate(input);
    reject(input);
  }
});

test('Valida cada ficha, incluso si sólo falla la última de 20', () => {
  for (const patch of [{ enabled: false }, { authorized: false }, { authorized: 1 },
    { currency: 'ARS' }, { item_id: 0 }, { subcategoria_id: null }, { modelo: '' },
    { item_nombre: ' ' }, { de_a_10: true }, { stock_real: 1 }, { stock_real: 2.5 }]) {
    const input = fixture(20);
    Object.assign(input.catalog[19], patch);
    reject(input);
  }
});

test('Rechaza cambios de precio y fracciones de centavo sin redondear', () => {
  for (const precio_venta of [0.28, 0.30, 0.2901, 0.2899, '0.29', 0, NaN, -0.29, Infinity]) {
    const input = fixture();
    input.catalog[0].precio_venta = precio_venta;
    reject(input);
  }
  for (const unitCents of [29.1, 28, 0, -29, '29', NaN, Number.MAX_SAFE_INTEGER + 1]) {
    const input = fixture();
    input.record.items[0].unitCents = unitCents;
    reject(input);
  }
});

test('Rechaza cantidades inválidas y aplica el múltiplo sin redondear ni recortar', () => {
  for (const cantidad of [0, -1, 1.5, '2', 11, NaN, Infinity]) {
    const input = fixture();
    input.record.items[0].cantidad = cantidad;
    reject(input);
  }
  const input = fixture();
  input.catalog[0].de_a_10 = 1;
  reject(input);
  input.record.items[0].cantidad = 10;
  assert.equal(resolve(input).items[0].cantidad, 10);
});

test('Sólo usa identificadores de fotos del catálogo, nunca una dirección externa',()=>{
  const c=fixture();
  c.catalog[0].catalogPhoto='catalogo/prueba_01.webp';
  assert.equal(resolve(c).articulos[0].foto_portada,'catalogo/prueba_01.webp');
  for (const id of ['https://externo.invalid/foto','../archivo','datos:ejemplo','/otra']) {
    c.catalog[0].catalogPhoto=id;
    assert.equal(resolve(c).articulos[0].foto_portada,undefined);
  }
});
