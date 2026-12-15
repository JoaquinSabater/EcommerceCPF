const test = require('node:test');
const assert = require('node:assert/strict');
const { importarBorrador, mismaSeleccion, prepararLineas } = require('../src/lib/cartDraft.ts');

// Productos ficticios para que las pruebas de la rama sean compartibles.
function caso(n = 20) {
  const items = Array.from({length:n}, (_,i) => ({ sku: 'FICTICIO'+(i+1), cantidad: i ? 4 : 5 }));
  const articulos = items.map(({sku}, i) => ({
    codigo_interno:sku, modelo:'Modelo '+i, item_nombre:'Funda de muestra', item_id:i+1,
    subcategoria_id:3, precio_venta:i ? 2.5 : 2, stock_real:10, de_a_10:0
  })).reverse();
  return {expiresAtMs:Date.now()+60000, items, articulos};
}
function destino(actual=[],saved=actual) {
  const queue = [];
  return {actual, leer:()=>JSON.stringify(saved), cargado:true, queue, actualizar:f=>queue.push(f)};
}
test('20 códigos, 81 unidades, un solo cambio después del clic',()=>{
  const b=caso(), d=destino();
  for (const value of [false,1,undefined,'true']) assert.equal(importarBorrador(b,value,d),'sin_confirmacion');
  assert.equal(d.queue.length,0);
  assert.equal(importarBorrador(b,true,d),'encolado');
  assert.equal(d.queue.length,1);
  const c=d.queue[0]([]);
  assert.deepEqual(c.map(x=>x.codigo_interno),b.items.map(x=>x.sku));
  assert.equal(c.reduce((a,r)=>a+r.cantidad,0),81);
  assert.equal(c.reduce((a,r)=>a+r.cantidad*r.precio_venta,0),200);
});
test('reapertura, en orden diferente o con notas, no reescribe',()=>{
  const b=caso(), c=prepararLineas(b).reverse();
  c[1].sugerencia='Nota de prueba';
  const d=destino(c);
  assert.equal(importarBorrador(b,true,d),'ya_cargado');
  assert.equal(d.queue.length,0);
});
test('doble clic y edición intercalada conservan la primera carga',()=>{
  const b=caso(), d=destino();
  importarBorrador(b,true,d); importarBorrador(b,true,d);
  const c=d.queue[0]([]); c[0].cantidad++;
  assert.equal(d.queue[1](c),c);
  assert.equal(mismaSeleccion(c,prepararLineas(b)),false);
});
for (const [mensaje,editar] of [
  ['cantidad',c=>c[0].cantidad++],['precio',c=>c[0].precio_venta++],
  ['identidad',c=>c[0].item_id++],['faltante',c=>c.pop()],['duplicado',c=>c[1]=c[0]]
]) test('no pisa un carrito con cambio de '+mensaje,()=>{
  const b=caso(), c=prepararLineas(b);
  editar(c);
  const d=destino(c);
  assert.equal(importarBorrador(b,true,d),'ocupado');
  assert.equal(d.queue.length,0);
});
for(const [mensaje,editar] of [
  ['caducado',b=>b.expiresAtMs=Date.now()],['sin stock en el último',b=>b.articulos[0].stock_real=3],
  ['múltiplo incorrecto',b=>b.articulos[0].de_a_10=1],['fracción',b=>b.items[0].cantidad=.5],
  ['precio con milésimas',b=>b.articulos[0].precio_venta=1.001],
  ['SKU faltante',b=>b.articulos.pop()],['repetido',b=>b.items[1]=b.items[0]],
  ['21 códigos',b=>Object.assign(b,caso(21))],['sin líneas',b=>Object.assign(b,caso(0))]
]) test('rechazo completo por '+mensaje,()=>{
  const b=caso(), d=destino();
  editar(b); assert.notEqual(importarBorrador(b,true,d),'encolado'); assert.equal(d.queue.length,0);
});
for (const [mensaje,leer] of [
  ['otra pestaña',()=>'[{}]'],['contenido corrupto',()=>'{'],['sin acceso',()=>{throw Error()}]
]) test('no escribe ante '+mensaje,()=>{
  const d=destino(); d.leer=leer; assert.notEqual(importarBorrador(caso(),true,d),'encolado'); assert.equal(d.queue.length,0);
});

test('Una nueva revisión con las mismas unidades conserva la anterior sin atribuirse su identidad',()=>{
  const first={...caso(),cartDraftId:'a'.repeat(64),cartDraftReadOnly:true};
  const d=destino(prepararLineas(first));
  assert.equal(importarBorrador({...first,cartDraftId:'b'.repeat(64)},true,d),'ocupado');
  assert.equal(importarBorrador({...first,cartDraftReadOnly:false},true,d),'ocupado');
  assert.equal(d.queue.length,0);
});
