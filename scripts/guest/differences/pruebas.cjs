'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const banco=require('./banco.cjs');

test('Veinte códigos, dos incidencias simultáneas, dieciocho intactos. Un lote',async()=>{
  const {db,data,sku,guestDifferences,lista}=banco();
  const items=structuredClone(data.items);
  data.articles[2].unit_cents=270;
  data.list=lista(data.articles,{version:'12.0'});
  data.stocks.set(sku(17),0);
  const out=await guestDifferences(db,37,items);
  assert.deepEqual(out,[{sku:sku(3),kind:'price',unitCents:270},{sku:sku(17),kind:'stock'}]);
  assert.deepEqual(items,data.items);
  assert.equal(data.bySku,1);
  assert.equal(items.filter(x=>!out.some(y=>y.sku===x.sku)).length,18);
  data.stocks.set(sku(17),4);
  items[2].unitCents=270;
  assert.deepEqual(await guestDifferences(db,37,items),[]);
});

test('Código sin lista acorde, identidad ambigua, beneficio y variante ausente se retienen sin precio',async()=>{
  const {db,data,sku,guestDifferences}=banco();
  data.articles[0].unit_cents=111;
  data.articles.push({...data.articles[1]});
  data.articles[2].override={promo:1};
  data.articles.splice(3,1);
  assert.deepEqual(await guestDifferences(db,37,data.items),
    [1,2,3,4].map(n=>({sku:sku(n),kind:'unavailable'})));
});

test('Múltiplo y faltante juntos. Sin sustituciones ni cantidades internas',async()=>{
  const {db,data,sku,guestDifferences,guestAdditional,lista}=banco();
  data.articles[0].step=10;
  data.list=lista(data.articles);
  data.stocks.set(sku(1),9);
  assert.deepEqual(await guestDifferences(db,37,data.items),
    [{sku:sku(1),kind:'stock'},{sku:sku(1),kind:'step',step:10}]);
  await assert.rejects(guestAdditional(db,37,[sku(1),sku(2)]),{code:'CHANGED'});
  data.stocks.set(sku(1),10);
  assert.deepEqual(await guestAdditional(db,37,[sku(1),sku(2)]),[
    {sku:sku(1),title:'Protector de cámara Samsung A1',cantidad:10,unitCents:200},
    {sku:sku(2),title:'Protector de cámara Samsung A2',cantidad:1,unitCents:250}]);
});

test('Máximo web de 250, sin repetidos ni truncamiento',async()=>{
  const {db,data,guestDifferences}=banco(251);
  assert.deepEqual(await guestDifferences(db,37,data.items.slice(0,250)),[]);
  assert.equal(data.bySku,13);
  for(const rows of [data.items,[],[data.items[0],data.items[0]],[{...data.items[0],cantidad:0}]])
    await assert.rejects(guestDifferences(db,37,rows),{code:'INVALID'});
  assert.equal(data.bySku,13);
});

test('Solo con titular y condiciones verificados, sin acceso a otros precios',async()=>{
  const {db,data,sku,guestDifferences,guestAdditional}=banco();
  for(const id of [0,-1,2223,38])await assert.rejects(guestDifferences(db,id,data.items),{code:'ACCOUNT'});
  data.flags.condiciones_verificadas=0;
  await assert.rejects(guestAdditional(db,37,[sku(1)]),{code:'ACCOUNT'});
  data.flags.condiciones_verificadas=1;
  data.flags.vence=Date.now()-1;
  await assert.rejects(guestDifferences(db,37,data.items),{code:'ACCOUNT'});
  data.list.estado='retenida';
  await assert.rejects(guestDifferences(db,37,data.items),{code:'CHECK'});
  assert.equal(data.bySku,0);
});

test('El índice de una edición no conserva selección, ficha anterior ni stock',async()=>{
  const {db,data,sku,searchGuestPage,StalePage,lista}=banco(50);
  const search=(q='',cursor,priced=true,seleccion=[])=>searchGuestPage(db,{q,cursor,seleccion},priced);
  const base=await search('',undefined,true,[sku(40)]);
  assert.equal(base.picks[0].sku,sku(40));
  assert(base.next);
  base.products[0].sku='MODIFICADO';
  const same=await search();
  assert.equal(same.products[0].sku,sku(1));
  assert.deepEqual(same.picks,[]);
  assert.equal(same.revision,base.revision);
  data.stocks.set(sku(2),0);
  assert.equal((await search(sku(2))).products.length,0);
  data.sheets[1]=data.edit(2,'zafiro');
  await assert.rejects(search('',base.next),StalePage);
  data.stocks.set(sku(2),5);
  assert.deepEqual((await search('zafiro')).products.map(x=>x.sku),[sku(2)]);
  data.articles[1].unit_cents=430;
  assert.equal((await search(sku(2))).products.length,0);
  data.list=lista(data.articles,{version:'12.0'});
  assert.equal((await search(sku(2))).products[0].cents,430);
  data.list.cantidad--;
  await assert.rejects(search(),/incompleta/);
  data.list.cantidad++;
  data.list.filasJson+=' ';
  await assert.rejects(search(),/no verificada/);
  data.list=lista(data.articles,{vence:Date.now()-1});
  await assert.rejects(search(),/vencida/);
});

test('Consultas concurrentes conservan filtros y política de visibilidad',async()=>{
  const {db,sku,searchGuestPage}=banco(50);
  await Promise.all(Array.from({length:16},async(_,i)=>{
    const code=sku(i+1),priced=i%2===0;
    const result=await searchGuestPage(db,{q:code,seleccion:[code]},priced);
    for(const list of [result.products,result.picks]){
      assert.deepEqual(list.map(x=>x.sku),[code]);
      assert.equal('cents' in list[0],priced);
    }
  }));
});

test('No guardar una línea cuyo modelo podría truncarse o contener caracteres invisibles',async()=>{
  const {db,data,guestAdditional,sku}=banco();
  for(const model of ['omitir\u200bmodelo','x'.repeat(250)]){
    data.articles[0].model=model;
    await assert.rejects(guestAdditional(db,37,[sku(1)]),{code:'CHANGED'});
  }
});

test('La identidad duplicada no se oculta detrás de una fila con precio diferente',async()=>{
  const {db,data,searchGuestPage}=banco();
  data.articles.unshift({...data.articles[0],unit_cents:215});
  await assert.rejects(searchGuestPage(db,{q:'',seleccion:[]},true),/no unívoca/);
});

// Ruta invitado con autenticación ficticia y validación de pedido real.
function ruta(){
  const {load,data,sku,lista}=banco();
  const origin='https://tienda.invalid';
  Object.assign(data.env,{NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ENABLED:'1',GUEST_CART_CHECKOUT:'1',
    GUEST_CART_ORIGIN:origin,GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0',
    JWT_SECRET:require('node:crypto').randomBytes(32).toString('hex')});
  const {handleGuest}=load('./guestApplication');
  const previousCents=data.items.map(l=>l.unitCents);
  const selection={cartId:'a'.repeat(32),items:data.items.map(({sku,cantidad})=>({sku,cantidad}))};
  async function post(fields={},checkout=false){
    const req=new Request(origin,{method:'POST',headers:{'content-type':'application/json',origin},
      body:JSON.stringify({...selection,...fields})});
    req.cookies=new Map();
    const res=await handleGuest(req,checkout);
    return {status:res.status,body:await res.json()};
  }
  return {post,previousCents,data,sku,lista};
}
test('Visitante habilitado, faltante y precio en la misma respuesta, revisión posterior firmada',async()=>{
  const {post,data,previousCents,sku,lista}=ruta();
  data.articles[0].unit_cents=235;
  data.list=lista(data.articles,{version:'12.0'});
  data.stocks.set(sku(2),0);
  const changed=await post({previousCents});
  assert.deepEqual(changed,{status:409,body:{code:'DIFFERENCES',differences:[
    {sku:sku(1),kind:'price',unitCents:235},{sku:sku(2),kind:'stock'}]}});
  data.stocks.set(sku(2),30);
  assert.deepEqual(await post({previousCents}),{status:409,body:{code:'DIFFERENCES',differences:[
    {sku:sku(1),kind:'price',unitCents:235}]}});
  previousCents[0]=235;
  const review=await post({previousCents});
  assert.equal(review.status,200);
  assert.equal(review.body.totalCents,20175);
  assert.equal(review.body.lines.length,20);
  const {proof,expires}=review.body;
  assert.equal((await post({proof,expires,previousCents},true)).body.code,'INVALID');
  assert.equal((await post({previousCents:[]})).body.code,'INVALID');
});
test('Acuse prioritario ante faltante posterior y conservación del contrato con la opción apagada',async()=>{
  const {post,data,previousCents,sku}=ruta();
  data.prior=[{cliente_id:37,pedido_id:901}];
  data.stocks.set(sku(6),0);
  assert.deepEqual(await post({previousCents}),{status:200,body:{recovered:true,orderId:901,canConfirm:true}});
  assert.equal(data.bySku,0);
  data.prior=[];
  data.env.GUEST_CATALOG_V154='0';
  assert.equal((await post({previousCents})).body.code,'INVALID');
  assert.equal((await post()).body.code,'CHECK');
  data.stocks.set(sku(6),40);
  assert.equal((await post()).body.totalCents,20000);
});
