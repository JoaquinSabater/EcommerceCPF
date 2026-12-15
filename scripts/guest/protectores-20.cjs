'use strict';
// Piloto ARM · 14/12/2026 · Dirección y Tecnología.
// Desde la entrega privada ejecutar python3 scripts/guest/mysql/aislado.py scripts/guest/protectores-20.cjs
// Sólo datos ficticios. Prueba de catálogo, revisión y transacción del servidor.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const precios = require('./precios.cjs');

module.exports = async (pool, load) => {
  const query = async (sql, args = []) => (await pool.query(sql, args))[0];
  const [instance] = await query('SELECT DATABASE() AS db, @@global.skip_networking AS offline');
  assert.match(instance.db, /^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(instance.offline), 1);
  assert.equal(load('@/data/mysql').db, pool);
  const { getGuestCatalog } = load('@/lib/guestCatalog');
  const { reviewGuest, confirmGuest } = load('@/lib/guestOrder');
  await query(readFileSync(join(__dirname, '../../scripts/guest-orders.sql'), 'utf8'));
  await require('./mysql/lista.cjs')(pool);

  const products = Array.from({ length: 20 }, (_, i) => ({
    sku: 'PROTEC' + String(i + 1).padStart(2, '0'),
    unit_cents: i ? 250 : 200, step: 1,
  }));
  // El ítem 3 del banco de ensayo es el protector de cámara de venta individual.
  const articles = products.map(({ sku, unit_cents }, i) =>
    [sku, 'Modelo ' + (i + 1), 3, unit_cents / 100, 'SALA', 0, 22, sku]);
  await query('INSERT INTO articulos (codigo_interno, modelo, item_id, precio_venta, ubicacion, es_pesificado, stock_actual, code) VALUES ?', [articles]);
  await query('INSERT INTO ensayo_stock VALUES ?', [products.map(({ sku }) => [sku, 22, 2])]);
  await query('INSERT INTO ensayo_admisibles VALUES ?', [products.map(({ sku }) => [sku])]);
  await query('UPDATE carrito_invitado_lista_arm SET ?', [precios(products)]);
  const stock = () => query("SELECT sku, fisico, comprometido FROM ensayo_stock WHERE sku LIKE 'PROTEC%' ORDER BY sku");
  const before = await stock();
  const catalog = await getGuestCatalog(pool, undefined, true);
  assert.deepEqual(catalog.products.map(p => [p.sku, p.cents]), products.map(p => [p.sku, p.unit_cents]));
  assert.ok(catalog.products.every(p => p.title === 'Protector de cámara'));

  const policy = { key: randomBytes(32), first: 20000, repeat: 0 };
  const review = (draft, account = 37) => reviewGuest(pool, account, draft, policy);
  const confirm = (body, account = 37) => confirmGuest(account, body, policy);
  const signOff = (draft, { proof, expires }) => ({ ...draft, proof, expires });
  const units = lines => lines.reduce((sum, item) => sum + item.cantidad, 0);
  const draft = {
    cartId: randomBytes(16).toString('hex'),
    items: catalog.products.map(({ sku }, i) => ({ sku, cantidad: i ? 4 : 5 })),
  };
  const original = await review(draft);
  assert.equal(units(original.lines), 81);
  assert.equal(original.totalCents, 20000);
  assert.equal(original.minimumCents, 20000);
  const edited = structuredClone(draft);
  edited.items.at(-1).cantidad += 2;
  // La prueba de conformidad de la versión anterior no autoriza el nuevo total.
  await assert.rejects(confirm(signOff(edited, original)), { code: 'CHANGED' });
  const revised = await review(edited);
  const reopened = await review(JSON.parse(JSON.stringify(edited)));
  assert.deepEqual(reopened.lines, revised.lines);
  assert.equal(units(reopened.lines), 83);
  assert.equal(reopened.lines.at(-1).cantidad, 6);
  assert.equal(reopened.totalCents, 20500);
  const body = signOff(edited, reopened);
  await assert.rejects(confirm(body, 38), { code: 'CHANGED' });
  assert.deepEqual(await stock(), before);
  for (const table of ['pedido_preliminar', 'pedido_preliminar_detalle', 'carrito_invitado_acuses']) {
    assert.deepEqual(await query('SELECT * FROM ' + table), []);
  }
  console.log('PASS 20 SKU · 81 → 83 unidades · USD 200 → 205. Nueva conformidad obligatoria, sin reservas ni pedidos antes de confirmar.');

  // La primera respuesta no llega al cliente. Reintentar y reabrir deben recuperar el mismo pedido.
  await confirm(body);
  const retry = await confirm(body);
  assert.equal(retry.repeated, true);
  assert.deepEqual(await review(edited), { recovered: true, orderId: retry.orderId });
  await assert.rejects(review(edited, 38), { code: 'USED' });
  assert.deepEqual(await query('SELECT id, cliente_id FROM pedido_preliminar'), [{ id: retry.orderId, cliente_id: 37 }]);
  assert.deepEqual(await query('SELECT pedido_id, cliente_id FROM carrito_invitado_acuses'), [{ pedido_id: retry.orderId, cliente_id: 37 }]);
  const detail = await query('SELECT pedido_preliminar_id, articulo_codigo_interno, cantidad_solicitada, precio_unitario FROM pedido_preliminar_detalle ORDER BY articulo_codigo_interno');
  assert.deepEqual(detail.map(r => [r.pedido_preliminar_id, r.articulo_codigo_interno, r.cantidad_solicitada, Number(r.precio_unitario)]),
    edited.items.map(({ sku, cantidad }, i) => [retry.orderId, sku, cantidad, products[i].unit_cents / 100]));
  console.log('PASS Reintento y recuperación por la misma cuenta. Un solo preliminar, un acuse y 20 renglones verificados en MySQL temporal.');
};
