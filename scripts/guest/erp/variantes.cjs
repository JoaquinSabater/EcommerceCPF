'use strict';
// 1.4.0-rc.5 · 15/12/2026 · Tecnología. Solo con el motor temporal de mysql/aislado.py.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { sembrar } = require('../mysql/lista.cjs');

module.exports = async (pool, load) => {
  const sql = async (statement, params = []) => (await pool.execute(statement, params))[0];
  const [instance] = await sql('SELECT DATABASE() AS db, @@global.skip_networking AS offline');
  assert.match(instance.db, /^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(instance.offline), 1);
  assert.equal(load('@/data/mysql').db, pool);
  const { getGuestCatalog } = load('@/lib/guestCatalog');
  const { reviewGuest, confirmGuest } = load('@/lib/guestOrder');
  const policy = { first: 20000, repeat: 0, key: randomBytes(32) };
  const catalog = async () => (await getGuestCatalog(pool, undefined, true)).products;
  const review = body => reviewGuest(pool, 37, body, policy);
  const confirm = body => confirmGuest(37, body, policy);
  const selection = (...items) => ({ cartId: randomBytes(16).toString('hex'), items });
  const unavailable = err => err.code === 'CHECK' || err.code === 'CHANGED';

  // Una sola ficha web y dos artículos. Los códigos son independientes de los nombres.
  const title = 'Diseño 74 - Silky';
  const a = 'SILKY074A', b = 'SILKY074B';
  const references = [{sku:a, unit_cents:200, step:1}, {sku:b, unit_cents:300, step:1}];
  await sql("INSERT INTO marcas (id,nombre) VALUES (741,'Samsung'),(742,'Apple'),(743,'Genérico')");
  assert.deepEqual((await sql('SELECT id FROM categorias_principales WHERE id IN (1,2,3) ORDER BY id')).map(x=>x.id), [1,2,3]);
  await sql("INSERT INTO subcategorias (id,nombre,categoria_principal_id) VALUES (740,'Fundas',1)");
  await sql('INSERT INTO items (id,nombre,subcategoria_id,disponible,de_a_10,club_sub_dolar) VALUES (740,?,740,1,0,0)', [title]);
  await sql(`INSERT INTO item_detalle
    (item_id,descripcion,contenido_especial,categoria_best_sellers,categoria_magsafe,categoria_ofertas,categoria_iphone,categoria_nuevos_ingresos)
    VALUES (740,'Texto de portada',0,1,1,1,1,1)`);
  await sql(`INSERT INTO articulos (codigo_interno,marca_id,modelo,item_id,precio_venta,ubicacion,es_pesificado,stock_actual)
    VALUES (?,741,'A03S',740,2.00,'SALA',0,999),(?,742,'iPhone 15',740,3.00,'SALA',0,999)`, [a,b]);
  await sql('INSERT INTO ensayo_stock (sku,fisico,comprometido) VALUES (?,105,5),(?,25,5)', [a,b]);
  await sql('INSERT INTO ensayo_admisibles (sku) VALUES (?),(?)', [a,b]);
  await sembrar(pool, references);

  const expected = [
    [a, title, 'Samsung', 'A03S', 'Diseño 74 - Silky Samsung A03S', 200],
    [b, title, 'Apple', 'iPhone 15', 'Diseño 74 - Silky Apple iPhone 15', 300],
  ];
  const fields = p => [p.sku,p.title,p.brand,p.model,p.description,p.cents];
  const products = await catalog();
  assert.deepEqual(products.map(fields), expected);
  assert(products.every(p=>p.category==='Fundas'));
  assert.doesNotMatch(JSON.stringify(products), /categoria_|club_sub_dolar|best.sellers|ofertas|magsafe|nuevos.ingresos|Texto de portada|stock_real/i);
  await sql(`UPDATE item_detalle SET categoria_best_sellers=0,categoria_magsafe=0,categoria_ofertas=0,
    categoria_iphone=0,categoria_nuevos_ingresos=0 WHERE item_id=740`);
  assert.deepEqual(await catalog(), products);
  console.log('PASS · Dos SKU de Diseño 74 - Silky. Descripción por ítem, marca y modelo. Las cinco etiquetas de portada no alteran el catálogo.');

  // Orden inverso al de la consulta. Cada precio, cantidad y descripción debe seguir a su código.
  const draft = selection({sku:b,cantidad:20}, {sku:a,cantidad:70});
  const quote = await review(draft);
  assert.deepEqual(quote.lines.map(fields), [expected[1], expected[0]]);
  assert.deepEqual(quote.lines.map(l=>[l.cantidad,l.subtotal]), [[20,6000],[70,14000]]);
  assert.equal(quote.totalCents, 20000);
  const signed = {...draft, proof:quote.proof, expires:quote.expires};
  await assert.rejects(review(selection({sku:b,cantidad:21})), {code:'CHANGED'});
  await assert.rejects(review(selection({sku:a,cantidad:101})), {code:'CHANGED'});
  await assert.rejects(review(selection({sku:title,cantidad:100})), {code:'INVALID'});
  await assert.rejects(review(selection({sku:a,cantidad:100,description:expected[1][4]})), {code:'INVALID'});
  await assert.rejects(confirm({...signed,items:[{sku:a,cantidad:20},{sku:b,cantidad:70}]}), unavailable);
  await sql('UPDATE ensayo_stock SET comprometido=fisico WHERE sku=?', [b]);
  assert.deepEqual((await catalog()).map(fields), [expected[0]]);
  assert.equal((await review(selection({sku:a,cantidad:100}))).totalCents, 20000);
  await assert.rejects(confirm(signed), unavailable);
  await sql('UPDATE ensayo_stock SET comprometido=5 WHERE sku=?', [b]);
  console.log('PASS · Cada variante respeta sus propias existencias y compromisos. No se acepta el diseño como código ni una descripción impuesta por el visitante.');

  await sql('UPDATE articulos SET marca_id=743 WHERE codigo_interno=?', [a]);
  await assert.rejects(confirm(signed), {code:'CHANGED'});
  assert.equal((await review(draft)).lines[1].description, 'Diseño 74 - Silky Genérico A03S');
  // La etiqueta visible puede coincidir aun cuando se reasignó la marca.
  await sql("UPDATE marcas SET nombre='Samsung' WHERE id=743");
  assert.deepEqual((await catalog()).map(fields), expected);
  await assert.rejects(confirm(signed), {code:'CHANGED'});
  await sql("INSERT INTO marcas (id,nombre) VALUES (0,'Sin identificar')");
  await sql('UPDATE articulos SET marca_id=0 WHERE codigo_interno=?', [a]);
  assert.deepEqual((await catalog()).map(fields), [expected[1]]);
  await assert.rejects(review(draft), unavailable);
  await assert.rejects(confirm(signed), unavailable);
  await sql('UPDATE articulos SET marca_id=743 WHERE codigo_interno=?', [a]);
  await sql("UPDATE marcas SET nombre='   ' WHERE id=743");
  assert.deepEqual((await catalog()).map(fields), [expected[1]]);
  await assert.rejects(review(draft), unavailable);
  await assert.rejects(confirm(signed), unavailable);
  // La réplica puede exigir integridad referencial o admitir una marca huérfana.
  try {
    await sql('UPDATE articulos SET marca_id=999 WHERE codigo_interno=?', [a]);
    assert.deepEqual((await catalog()).map(fields), [expected[1]]);
    await assert.rejects(review(draft), unavailable);
    await assert.rejects(confirm(signed), unavailable);
  } catch (err) {
    if (err.code !== 'ER_NO_REFERENCED_ROW_2') throw err;
  }
  await sql('UPDATE articulos SET marca_id=741 WHERE codigo_interno=?', [a]);
  console.log('PASS · El cambio de marca exige revisar aun con igual nombre. Si falta el nombre o el identificador es cero, se excluye esa variante.');

  for (const rubro of [2,3]) {
    await sql('UPDATE subcategorias SET categoria_principal_id=? WHERE id=740', [rubro]);
    assert.deepEqual(await catalog(), []);
    await assert.rejects(review(draft), unavailable);
    await assert.rejects(confirm(signed), unavailable);
  }
  await sql('UPDATE subcategorias SET categoria_principal_id=1 WHERE id=740');
  for (const table of ['pedido_preliminar','pedido_preliminar_detalle','carrito_invitado_acuses']) {
    assert.equal((await sql('SELECT COUNT(*) n FROM '+table))[0].n, 0);
  }
  console.log('PASS · Repuestos y Otros se descartan aunque los SKU estén en la lista. El cambio posterior a la revisión también bloquea la confirmación.');

  const final = await review(draft);
  const confirmed = await confirm({...draft,proof:final.proof,expires:final.expires});
  assert.equal(confirmed.repeated, false);
  const rows = await sql(`SELECT pedido_preliminar_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario
    FROM pedido_preliminar_detalle ORDER BY articulo_codigo_interno`);
  assert.deepEqual(rows.map(r=>[r.pedido_preliminar_id,r.articulo_codigo_interno,r.cantidad_solicitada,Number(r.precio_unitario)]),
    [[confirmed.orderId,a,70,2],[confirmed.orderId,b,20,3]]);
  assert.equal((await sql('SELECT COUNT(*) n FROM pedido_preliminar'))[0].n, 1);
  assert.equal((await sql('SELECT COUNT(*) n FROM carrito_invitado_acuses'))[0].n, 1);
  console.log('PASS · Un preliminar de USD 200 con dos códigos distintos. MySQL conserva cantidades y precios por variante.');
};
