'use strict';
// Las dos entradas HTTP y handleGuest son reales. Cada caso usa una sesión y un
// entorno aislados. Cualquier intento de venta local se registra aunque la ruta
// capture la excepción y responda con un error genérico.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const {randomBytes}=require('node:crypto');
const ts=require('typescript');
const {finalItems}=require('./guest/whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const previousCents=finalItems.map(row=>row.unitCents);
const origin='https://tienda.invalid';
const account={id:37,account:101};
const review={cartId:'a'.repeat(32),items};
const ticket={proof:'b'.repeat(64),expires:Date.now()+600000};
const confirm={...review,...ticket};
const quote={state:'quote',currency:'USD',purchase:'first',revision:'r168',allowed:true,
  lines:finalItems.map(({sku,cantidad,title,unitCents})=>({sku,cantidad,title,cents:unitCents,subtotal:unitCents*cantidad,
    brand:'Muestra',step:1,model:'Prueba',description:''})),totalCents:20500,expires:ticket.expires};
const empty={state:'empty'};
const recorded={state:'recorded',orderId:168,revision:quote.revision,repeated:false};
const receipt={orderId:168,recovered:true};
const compiled=new Map();
function compile(name){
  const file=require.resolve('../src/'+name+'.ts');
  if(!compiled.has(file)){
    const {outputText}=ts.transpileModule(readFileSync(file,'utf8'),{
      fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
    });
    compiled.set(file,compileFunction(outputText,['require','exports','process','fetch'],{filename:file}));
  }
  return compiled.get(file);
}
class GuestIssue extends Error {
  constructor(code,sku){super(code);Object.assign(this,{code,sku});}
}
function fixture(replies=[],settings={},session=account){
  const calls=[],inputs=[],forbidden=[];
  const env={GUEST_CART_ENABLED:'1',NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_CHECKOUT:'1',
    GUEST_CART_ORIGIN:origin,JWT_SECRET:randomBytes(32).toString('hex'),
    GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0',GUEST_CATALOG_V154:'1',
    GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',
    GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',...settings};
  const block=name=>()=>{forbidden.push(name);throw new Error(name);};
  const db=new Proxy({},{get:(_,name)=>block('db.'+String(name))()});
  const accountEnabled=()=>env.GUEST_ACCOUNT_V165==='1'&&env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1';
  const modules={
    'node:crypto':require('node:crypto'),'@/data/mysql':{db},
    './auth':{verifyAuth:block('verifyAuth'),isAdmin:block('isAdmin')},
    './guestSession':{accountEnabled,activeAccount:async()=>typeof session==='function'?session():session},
    './guestOrder':{GuestIssue,reviewGuest:block('reviewGuest'),confirmGuest:block('confirmGuest')},
    './guestDifferences':{guestDifferences:block('guestDifferences')},
    './erpTransport168':{async exchange168(request){
      calls.push(request);
      if(!replies.length)return block('Intercambio ERP inesperado')();
      const reply=replies.shift();
      if(reply instanceof Error)throw reply;
      const {schema,action,channel,customerId,operation,selection}=request;
      return {schema,action,channel,customerId,operation,selection,...reply};
    }}
  };
  function load(name){
    const exports={};
    const resolve=id=>Object.hasOwn(modules,id)?modules[id]:block(id)();
    compile(name)(resolve,exports,{env},block('fetch'));
    return exports;
  }
  const erp=load('lib/erp168');
  modules['./erp168']={...erp,erpAccount(input,policy){
    inputs.push(JSON.parse(JSON.stringify(input)));
    return erp.erpAccount(input,policy);
  }};
  modules['@/lib/guestApplication']=load('lib/guestApplication');
  const routes={revisar:load('app/api/invitado/revisar/route'),confirmar:load('app/api/invitado/confirmar/route')};
  async function post(route,body,status=200){
    const req=new Request(origin+'/api/invitado/'+route,{method:'POST',body:JSON.stringify(body),
      headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'}});
    req.cookies={has:()=>false};
    const result=await routes[route].POST(req);
    assert.deepEqual(forbidden,[]);
    const data=await result.json();
    assert.equal(result.status,status,JSON.stringify({route,code:data.code,expected:status,actual:result.status}));
    assert.match(result.headers.get('cache-control'),/no-store/);
    return data;
  }
  return {calls,inputs,post};
}

test('Web · 20 protectores. Sólo el identificador de la sesión, revisión y firma para confirmar',async()=>{
  const {calls,inputs,post}=fixture([empty,quote,empty,quote,recorded]);
  const result=await post('revisar',{...review,previousCents});
  assert.equal(result.lines.length,20);
  assert.equal(result.totalCents,20500);
  assert.equal(result.minimumCents,20000);
  assert.equal(result.canConfirm,true);
  assert.match(result.proof,/^[0-9a-f]{64}$/);
  assert.equal(result.expires,ticket.expires);
  const signed={...review,proof:result.proof,expires:result.expires};
  assert.deepEqual(await post('confirmar',signed),{orderId:168,repeated:false});
  assert.deepEqual(inputs,[
    {action:'review',channel:'web',customerId:account.id,...review,previousCents},
    {action:'confirm',channel:'web',customerId:account.id,...signed}
  ]);
  assert.deepEqual(calls.map(r=>r.action),['status','review','status','review','confirm']);
  assert.equal(new Set(calls.map(r=>r.selection)).size,1);
  for(const call of calls){
    assert.equal(call.channel,'web');
    assert.equal(call.operation,review.cartId);
    assert.equal(call.customerId,account.id);
    assert.equal(call.link,undefined);
    assert.deepEqual(call.items,call.action==='status'?undefined:items);
    for(const key of ['previousCents','proof','expires','account','sellerId'])assert(!Object.hasOwn(call,key));
  }
});

test('Web · sin sesión o con activación incompleta, nunca se usa el circuito anterior',async()=>{
  const absent=fixture([],{},null);
  assert.deepEqual(await absent.post('revisar',review,401),{code:'LOGIN'});
  assert.deepEqual(absent.calls,[]);
  for(const flag of ['GUEST_ERP_V168','NEXT_PUBLIC_GUEST_ERP_V168','GUEST_ACCOUNT_V165','NEXT_PUBLIC_GUEST_ACCOUNT_V165']){
    const {calls,post}=fixture([],{[flag]:'0'});
    assert.deepEqual(await post('revisar',review,503),{code:'ERP_UNAVAILABLE'});
    assert.deepEqual(await post('confirmar',confirm,503),{code:'ERP_UNAVAILABLE'});
    assert.deepEqual(calls,[]);
  }
});

test('Web · descarta precio, vendedor, cuenta, canal o acción impuestos por el navegador',async()=>{
  const {calls,post}=fixture();
  for(const [route,base] of [['revisar',review],['confirmar',confirm]]){
    for(const extra of [{price:1},{vendedor_id:3},{customerId:88},{account:55},{channel:'whatsapp'},
      {action:'status'},{items:[{...items[0],unitCents:1}]},{items:[{...items[0],sellerId:3}]},
      route==='revisar'?ticket:{previousCents}]){
      assert.deepEqual(await post(route,{...base,...extra},400),{code:'INVALID'});
    }
  }
  assert.deepEqual(calls,[]);
});

test('Web · revisión habilitada con cierre apagado, y mínimo insuficiente con cierre habilitado',async()=>{
  const disabled=fixture([empty,quote],{GUEST_CART_CHECKOUT:'0'});
  assert.equal((await disabled.post('revisar',review)).canConfirm,false);
  assert.deepEqual(await disabled.post('confirmar',confirm,404),{code:'OFF'});
  assert.deepEqual(disabled.calls.map(r=>r.action),['status','review']);
  const line=quote.lines[0];
  const short=fixture([empty,{...quote,lines:[line],totalCents:line.subtotal}]);
  assert.equal((await short.post('revisar',{...review,items:[items[0]]})).canConfirm,false);
});

test('Web · conserva diferencias por código y propaga el rechazo del ERP sin vender',async()=>{
  const {post,calls}=fixture([empty,quote,empty,{state:'denied',reason:'ACCOUNT'}]);
  const old=previousCents.slice();
  old[0]++;
  assert.deepEqual(await post('revisar',{...review,previousCents:old},409),
    {code:'DIFFERENCES',differences:[{sku:items[0].sku,kind:'price',unitCents:previousCents[0]}]});
  assert.deepEqual(await post('confirmar',confirm,403),{code:'ACCOUNT'});
  assert.deepEqual(calls.map(r=>r.action),['status','review','status','review']);
});

test('Web · si se pierde el acuse, consulta estado y recupera sin repetir la escritura',async()=>{
  const offline=new Error('Interrupción de ensayo');
  const {post,calls}=fixture([offline,empty,quote,empty,quote,offline,recorded,recorded]);
  assert.deepEqual(await post('revisar',review,503),{code:'ERP_UNAVAILABLE'});
  const {proof,expires}=await post('revisar',review);
  assert.deepEqual(await post('confirmar',{...review,proof,expires},503),{code:'ERP_PENDING'});
  const recovered=await post('revisar',review);
  assert.equal(recovered.orderId,receipt.orderId);
  assert.equal(recovered.recovered,true);
  assert.deepEqual(await post('confirmar',{...review,proof,expires:1}),{orderId:168,repeated:true});
  assert.deepEqual(calls.map(r=>r.action),['status','status','review','status','review','confirm','status','status']);
});

test('Web · la sesión fue revocada mientras el ERP revalidaba el pedido',async()=>{
  let reads=0;
  const {post,calls}=fixture([empty,quote,empty,quote],{},()=>++reads<3?account:null);
  const {proof,expires}=await post('revisar',review);
  assert.deepEqual(await post('confirmar',{...review,proof,expires},403),{code:'ACCOUNT'});
  assert(!calls.some(c=>c.action==='confirm'));
});
