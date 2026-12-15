// Pruebas del cierre local. Sin órdenes reales ni conexión a MySQL.
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkoutDraft, DraftConflict } = require('../src/lib/cartCheckout.ts');
const { resolveCartDraft } = require('../src/lib/resolveCartDraft.ts');

const denied = promise => assert.rejects(promise, error => {
  assert(error instanceof DraftConflict);
  assert.equal(error.message, new DraftConflict().message);
  return true;
});

function fixture() {
  const id = 37, recipient = 'cliente:37', digest = 'b'.repeat(64);
  const selected = Array.from({length:20}, (_, i) => ({
    sku:'MUESTRA'+(i+1), cantidad:i ? 4 : 5, unitCents:i ? 250 : 200,
  }));
  const f = {
    id, digest,
    config: { allowCheckout:true, allowed:new Set([id]), minimumCents:20000 },
    account: { subject:recipient, role:'cliente', enabled:true },
    entry: { seriesId:'ensayo_1', revision:3, digest,
      record: {recipient, active:true, expiresAtMs:Date.now()+60000, items:selected} },
    catalog: selected.map((line,i) => ({
      codigo_interno:line.sku, item_id:i+1, subcategoria_id:4, precio_venta:line.unitCents/100,
      modelo:'Modelo '+(i+1), item_nombre:'Funda', stock_real:15, de_a_10:0,
      enabled:true, authorized:true, currency:'USD',
    })),
    cart: selected.map(line => ({
      codigo_interno:line.sku, cantidad:line.cantidad, precio:line.unitCents/100,
    })),
    reads:[], updates:[], consumed:false,
  };
  f.reader = {
    async currentFor(...args) {
      f.reads.push(args);
      return f.consumed ? null : structuredClone(f.entry);
    },
    async loadAccount(clientId) {
      if (clientId !== id) return null;
      return structuredClone(f.account);
    },
    async loadCatalog(account,skus) {
      if (account.subject !== recipient) return [];
      return structuredClone(f.catalog.filter(a=>skus.includes(a.codigo_interno)).reverse());
    },
  };
  f.connection = {
    async execute(sql, params) {
      f.updates.push([sql,params]);
      if (f.consumed) return [{affectedRows:0}];
      f.consumed = true;
      return [{affectedRows:1}];
    }
  };
  f.run = () => checkoutDraft(f.connection, f.reader, resolveCartDraft, f.config, f.id, f.digest, f.cart);
  return f;
}

test('Una confirmación válida consume el enlace para la cuenta y revisión correctas', async()=>{
  const f=fixture();
  const result=await f.run();
  assert.equal(result.length,20);
  assert.equal(result.reduce((n,r)=>n+r.cantidad,0),81);
  assert.equal(result.reduce((n,r)=>n+r.cantidad*r.precio,0),200);
  assert.deepEqual(f.reads,[[f.digest,f.account.subject,true]]);
  assert.equal(f.updates.length,1);
  const [sql,params]=f.updates[0];
  for (const required of ['UPDATE carrito_wa_series','digest=NULL','expires_at_ms=NULL','items=NULL',
    'recipient=?','series_id=?','revision=?','digest=UNHEX(?)','expires_at_ms>?']) assert(sql.includes(required));
  assert.deepEqual(params.slice(0,4),[f.account.subject, f.entry.seriesId, f.entry.revision, f.digest]);
  assert(Number.isSafeInteger(params[4]) && params[4]<=Date.now());
  await denied(f.run());
  assert.equal(f.updates.length,1);
});

test('Si dos confirmaciones compiten sólo una puede consumir la revisión',async()=>{
  const f=fixture();
  const results=await Promise.allSettled([f.run(),f.run()]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert(results.find(r=>r.status==='rejected').reason instanceof DraftConflict);
  assert.equal(f.consumed,true);
});

test('Admite editar, quitar y reordenar, conserva notas y se limita al surtido vigente',async()=>{
  const f=fixture();
  f.cart.pop(); f.cart[0].cantidad=10; f.cart[0].sugerencia='  Caja cerrada  ';
  f.cart[1].stock_real=99999;
  f.cart.reverse();
  const result=await f.run();
  assert.equal(result.length,19);
  assert.deepEqual(result.map(r=>r.codigo_interno),f.cart.map(r=>r.codigo_interno));
  assert.deepEqual(result.at(-1),{codigo_interno:'MUESTRA1', cantidad:10, precio:2, sugerencia:'Caja cerrada'});
  assert.equal(result.some(item=>'stock_real' in item),false);
  assert.equal(result.reduce((s,r)=>s+r.cantidad*r.precio,0),200);
});

test('Una edición bajo el mínimo no consume el enlace y permite corregir cantidades',async()=>{
  const f=fixture();f.cart[19].cantidad--;
  await denied(f.run());assert.equal(f.updates.length,0);
  f.cart[19].cantidad+=2;
  const result=await f.run();
  assert.equal(result[19].cantidad,5);
  assert.equal(f.updates.length,1);
});

test('El modo de revisión, la cuenta fuera del piloto y datos de entrada inválidos cortan antes de consultar',async()=>{
  for (const change of [
    f=>f.config.allowCheckout=false, f=>f.config.allowed.clear(), f=>f.digest='otra',
    f=>f.cart=[], f=>f.cart.push(f.cart[0]), f=>f.cart=null,
  ]) {
    const f=fixture();change(f);await denied(f.run());
    assert.equal(f.reads.length,0);assert.equal(f.updates.length,0);
  }
});

test('Comprueba rol, habilitación, destinatario y vigencia antes de consumir',async()=>{
  for (const change of [
    f=>f.account=null, f=>f.account.role='chatbot', f=>f.account.role='prospecto',
    f=>f.account.subject='cliente:38', f=>f.account.enabled=false, f=>f.entry=null,
    f=>f.entry.record.recipient='cliente:38', f=>f.entry.digest='a'.repeat(64),
    f=>f.entry.record.active=false, f=>f.entry.record.expiresAtMs=Date.now(),
  ]) {
    const f=fixture();change(f);await denied(f.run());assert.equal(f.updates.length,0);
  }
});

test('Impide cambios de surtido, duplicados, importes distintos y cantidades inválidas sin recortar',async()=>{
  for (const change of [
    f=>f.cart[19].codigo_interno='AJENO123', f=>f.cart[19]=f.cart[1],
    f=>f.cart[0].precio+=0.01, f=>f.cart[0].precio='2', f=>f.cart[0].cantidad=4.5,
    f=>f.cart[0].cantidad=0, f=>f.cart[0].cantidad=-1, f=>f.cart[0].cantidad='5',
    f=>{f.cart[0].cantidad=10000; f.catalog[0].stock_real=11000;},
    f=>f.cart[0].sugerencia={texto:'Incorrecto'},
  ]) {
    const f=fixture();f.config.minimumCents=0;
    change(f);await denied(f.run());assert.equal(f.updates.length,0);
  }
});

test('Revalida catálogo, moneda, precio, autorización, stock y múltiplos al cierre',async()=>{
  for (const change of [
    f=>f.catalog.pop(), f=>f.catalog[19].precio_venta=2.51, f=>f.catalog[19].currency='ARS',
    f=>f.catalog[19].stock_real=3, f=>f.catalog[19].de_a_10=1,
    f=>f.catalog[19].enabled=false, f=>f.catalog[19].authorized=false,
    f=>f.cart[19].cantidad=16,
  ]) {
    const f=fixture();change(f);await denied(f.run());assert.equal(f.updates.length,0);
  }
});

test('Trata errores del repositorio y de la consulta como conflicto sin devolver datos internos',async()=>{
  for (const method of ['currentFor','loadAccount','loadCatalog']) {
    const f=fixture();
    f.reader[method]=async()=>{throw Error('detalle de prueba');};
    await denied(f.run());assert.equal(f.updates.length,0);
  }
});

test('Si la fila venció, cambió o se produjo un error de escritura no entrega renglones',async()=>{
  for (const result of [0,2,null]) {
    const f=fixture();
    f.connection.execute=async()=>{
      if (result===null)throw Error('detalle de prueba');
      return [{affectedRows:result}];
    };
    await denied(f.run());
  }
});
