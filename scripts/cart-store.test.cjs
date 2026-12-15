// Contratos de mysql2 simulados. No abre conexiones ni ejecuta la migración.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createCartReader, createCartStore} = require('../src/lib/cartStore.ts');
const {issueCartLink, readCartLink} = require('../src/lib/cartLink.ts');
const {resolveCartDraft} = require('../src/lib/resolveCartDraft.ts');

const account = {subject:'cliente:37', role:'cliente', enabled:true};
const who = account.subject, series = 'serie_1';
const hash = n => n.toString(16).padStart(64,'0');
const sku = 'FICTICIO1';
const sample = () => ({
  codigo_interno:sku, modelo:'Muestra', item_nombre:'Funda', precio_venta:'1.2300',
  stock_real:'20.0', item_id:16, subcategoria_id:2, de_a_10:0, distribuidor:0, promo:0,
});
function entry(revision, n=revision) {
  return {seriesId:series, revision, digest:hash(n), record:{
    active:true, recipient:who, expiresAtMs:Date.now()+60000,
    items:[{sku,cantidad:2,unitCents:123}],
  }};
}

function fixture(){
  const store = {series:new Map(), hashes:new Set(), catalog:[sample()], client:[{id:37}],
    sql:[], starts:0, commits:0, rollbacks:0, releases:0};
  const key = (recipient,serie) => recipient+'/'+serie;
  const db = {
    async execute(sql,args){
      store.sql.push([sql,args]);
      if(sql.includes('FROM clientes c WHERE'))return [structuredClone(store.client)];
      if(sql.includes('FROM articulos a JOIN'))return [structuredClone(store.catalog)];
      if(sql.includes('FROM carrito_wa_series WHERE digest')){
        const [digest,recipient] = args;
        return [structuredClone([...store.series.values()].filter(row=>row.digest===digest && row.recipient===recipient))];
      }
      throw Error('Consulta no prevista');
    },
    async getConnection(){
      let state;
      return {
        async beginTransaction(){
          store.starts++;
          state=structuredClone({series:store.series,hashes:store.hashes});
        },
        async execute(sql,args){
          store.sql.push([sql,args]);
          if(sql.startsWith('INSERT INTO carrito_wa_series')){
            assert.match(sql,/ON DUPLICATE KEY UPDATE revision = revision/);
            if(!state.series.has(key(...args))) state.series.set(key(...args),{revision:0});
            return [{}];
          }
          if(sql.startsWith('SELECT revision')){
            assert.match(sql,/FOR UPDATE$/);
            return [[{revision:String(state.series.get(key(...args)).revision)}]];
          }
          if(sql.startsWith('INSERT INTO carrito_wa_huellas')){
            if(state.hashes.has(args[0]))throw Object.assign(Error(),{code:'ER_DUP_ENTRY'});
            state.hashes.add(args[0]);return [{}];
          }
          if(sql.startsWith('UPDATE carrito_wa_series')){
            if(store.failWrite) throw Error('interrupción');
            const [revision,digest,expires_at_ms,items,recipient,series_id,expected] = args;
            const index = key(recipient,series_id);
            if(state.series.get(index)?.revision!==expected)return [{affectedRows:0}];
            state.series.set(index,{revision,digest,expires_at_ms,items,recipient,series_id});
            return [{affectedRows:1}];
          }
          throw Error('Escritura no prevista');
        },
        async commit(){store.commits++;Object.assign(store,state);},
        async rollback(){store.rollbacks++;},
        release(){store.releases++;},
      };
    }
  };
  return {state:store,db,...createCartStore(db)};
}

test('Una revisión nueva sustituye a la anterior y mantiene una huella irreutilizable', async()=>{
  const {repository:r,state}=fixture();
  const one=entry(1), two=entry(2);
  assert.equal(await r.publishIfNewer(one),true);
  assert.deepEqual(await r.currentFor(one.digest,who),one);
  assert.equal(await r.currentFor(one.digest,'cliente:38'),null);
  assert.equal(await r.publishIfNewer(two),true);
  assert.equal(await r.currentFor(one.digest,who),null);
  for(const input of [entry(1,4),entry(2,4),entry(3,1)])assert.equal(await r.publishIfNewer(input),false);
  assert.deepEqual(await r.currentFor(two.digest,who),two);
  assert.equal(state.hashes.size,2);
  assert.equal(state.starts,state.releases);assert.equal(state.commits,2);assert.equal(state.rollbacks,3);
});

test('La baja antes de emitir protege incluso ante reintentos y mensajes atrasados',async()=>{
  const {repository:r,revoke,state}=fixture();
  assert.equal(await revoke(who,series,5),true);
  assert.equal(await r.publishIfNewer(entry(5)),false);
  assert.equal(await r.publishIfNewer(entry(4)),false);
  const item=entry(6);
  assert.equal(await r.publishIfNewer(item),true);
  const writes=state.commits;
  assert.equal(await revoke(who,series,5),true);
  assert.equal(state.commits,writes);
  assert.deepEqual(await r.currentFor(item.digest,who),item);
  assert.equal(await revoke(who,series,6),true);
  assert.equal(await r.currentFor(item.digest,who),null);
  assert.equal(await r.publishIfNewer(entry(6,7)),false);
  assert.equal([...state.series.values()][0].items,null);
  assert.equal(await r.publishIfNewer(entry(7)),true);
});

test('Los límites de revisión se aplican por serie y por destinatario',async()=>{
  const {repository:r,revoke}=fixture();
  const one=entry(1), two=entry(1,2), three=entry(1,3);
  two.record.recipient='cliente:39';three.seriesId='otra';
  for(const row of [one,two,three])assert.equal(await r.publishIfNewer(row),true);
  await revoke(who,series,2);
  assert.deepEqual(await r.currentFor(two.digest,'cliente:39'),two);
  assert.deepEqual(await r.currentFor(three.digest,who),three);
});

test('Ante interrupción no se consume la huella ni se pierde la revisión anterior',async()=>{
  const {repository:r,state}=fixture();
  const one=entry(1), two=entry(2);
  await r.publishIfNewer(one);state.failWrite=true;
  await assert.rejects(r.publishIfNewer(two),/No se pudo guardar/);
  assert.equal(state.releases,2);assert.equal(state.rollbacks,1);
  assert.deepEqual(await r.currentFor(one.digest,who),one);
  state.failWrite=false;assert.equal(await r.publishIfNewer(two),true);
});

test('Rechaza registros inválidos sin adquirir conexión',async()=>{
  const {repository:r,state,revoke}=fixture();
  for(const edit of [
    e=>e.record.items.push(e.record.items[0]),e=>e.record.items[0].cantidad=0,
    e=>e.record.items[0].unitCents=1.25,e=>e.record.recipient='prospecto:37',
    e=>e.record.active=false,e=>e.record.expiresAtMs=Date.now(),e=>e.seriesId='',
    e=>e.revision=0,e=>e.digest='sin-huella',e=>e.record.items[0].campo='extra',
  ]){const e=entry(1);edit(e);assert.equal(await r.publishIfNewer(e),false);}
  assert.equal(await revoke(who,series,-1),false);assert.equal(state.starts,0);
});

test('La lectura de cierre bloquea en la misma conexión y valida el contenido persistido',async()=>{
  const {repository:r,state,db}=fixture();const e=entry(1);
  await r.publishIfNewer(e);
  const reader=createCartReader({execute:db.execute});
  assert.deepEqual(await reader.currentFor(e.digest,who,true),e);
  assert.match(state.sql.at(-1)[0],/FOR UPDATE$/);
  const row=[...state.series.values()][0];
  row.items=JSON.parse(row.items);
  assert.deepEqual(await r.currentFor(e.digest,who),e);
  assert.doesNotMatch(state.sql.at(-1)[0],/FOR UPDATE/);
  const before=structuredClone(row);
  for(const patch of [{items:'{'},{items:[]},{revision:'1.1'},{expires_at_ms:Date.now()-1},{series_id:' '}]) {
    Object.assign(row, before, patch);assert.equal(await r.currentFor(e.digest,who),null);
  }
});

test('El cliente debe ser canónico, habilitado y ajeno al modo administrador',async()=>{
  const {loadAccount,state}=fixture();
  for(const id of [0,'37',-1,2223,0.1,NaN])assert.equal(await loadAccount(id),null);
  assert.equal(state.sql.length,0);
  assert.deepEqual(await loadAccount(37),account);
  assert.match(state.sql[0][0],/c.habilitado = 1/);assert.deepEqual(state.sql[0][1],[37]);
  state.client=[];assert.equal(await loadAccount(37),null);
  state.client=[{id:36}];assert.equal(await loadAccount(37),null);
});

test('Consulta por códigos exactos con disponibilidad, stock neto y visibilidad de la cuenta',async()=>{
  const {loadCatalog,state}=fixture();
  const rows=await loadCatalog(account,[sku]);
  const [sql,args]=state.sql[0];
  assert.deepEqual(args,[37,sku]);
  for(const filter of ['a.codigo_interno IN (?)','i.disponible = 1','a.es_pesificado = 0',
    'c.contenidoEspecial = 1','d.contenido_especial','a.ubicacion <>','c.habilitado = 1',
    'calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno)',
    'stock_real > 0','ca.promocion_pedidos_count','p.descuento_percent > 0'])assert(sql.includes(filter));
  assert(!sql.includes(sku));
  assert.deepEqual(rows,[{codigo_interno:sku,modelo:'Muestra',item_nombre:'Funda',precio_venta:1.23,
    stock_real:20,item_id:16,subcategoria_id:2,de_a_10:0,enabled:true,authorized:true,currency:'USD'}]);
});

test('Evita consultas para SKU repetidos, más de veinte, identidad ajena o falta de permisos',async()=>{
  const {loadCatalog,state}=fixture();
  for(const skus of [[],[sku,sku],['*'],Array.from({length:21},(_,i)=>sku+i)])
    await assert.rejects(loadCatalog(account,skus));
  for(const patch of [{enabled:false},{role:'prospecto'},{subject:'cliente:037'},{subject:'chatbot:37'}])
    await assert.rejects(loadCatalog({...account,...patch},[sku]));
  assert.equal(state.sql.length,0);
});

test('Bloquea un beneficio aplicable y conserva las exclusiones de CartSidebar',async()=>{
  const {loadCatalog,state}=fixture();
  for(const patch of [{distribuidor:1},{promo:1},{distribuidor:null},{promo:null},{precio_venta:'1.2340'},
    {stock_real:0},{de_a_10:2},{codigo_interno:'OTRO999'}]){
    state.catalog=[{...sample(),...patch}];
    await assert.rejects(loadCatalog(account,[sku]));
  }
  for(const patch of [{subcategoria_id:24},{item_nombre:'Auriculares'}]){
    state.catalog=[{...sample(),...patch,distribuidor:1,promo:1}];
    assert.equal((await loadCatalog(account,[sku]))[0].precio_venta,1.23);
  }
  state.catalog=[];await assert.rejects(loadCatalog(account,[sku]));
});

test('La relectura de un enlace usa el catálogo nuevo y vuelve a validar cantidades',async()=>{
  const f=fixture(), deps={...f,resolveCartDraft};
  const approval={requested:true,approved:true,seriesId:series,revision:1,recipient:who,
    expiresAtMs:Date.now()+60000,items:[{sku,cantidad:10,unitCents:123}]};
  f.state.catalog[0].de_a_10=1;
  const ref=await issueCartLink(approval,account,deps);
  assert.equal((await readCartLink(ref,account,deps)).items[0].cantidad,10);
  f.state.catalog[0].stock_real='9';
  await assert.rejects(readCartLink(ref,account,deps));
  f.state.catalog[0].stock_real='20';f.state.catalog[0].precio_venta='1.24';
  await assert.rejects(readCartLink(ref,account,deps));
});

test('Reordena veinte fichas y rechaza duplicados aunque el número de filas coincida',async()=>{
  const {state,loadCatalog}=fixture();
  const codes=Array.from({length:20},(_,i)=>'MUESTRA'+(i+1));
  state.catalog=codes.map(codigo_interno=>({...sample(),codigo_interno})).reverse();
  const list=await loadCatalog(account,codes);
  assert.deepEqual(list.map(r=>r.codigo_interno),codes);
  assert.deepEqual(state.sql[0][1],[37,...codes]);
  state.catalog[19]=state.catalog[0];
  await assert.rejects(loadCatalog(account,codes));
});
