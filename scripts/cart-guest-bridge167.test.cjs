'use strict';
// 1.6.7 · Intercambios simulados. Los únicos datos del comprador son de ensayo.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const ts=require('typescript');
const {finalItems}=require('./guest/whatsapp/arm/selecciones.json');
const profile={
  business:'Mayorista de ensayo',cuit:'30000000015',contact:'Contacto de ensayo',
  phone:'1100000041',email:'compra@example.invalid',address:'Calle de prueba 123',
  city:'Ciudad de ensayo',province:'Buenos Aires',zip:'8000',nombre:'Nombre',apellido:'Apellido',
  provincia_id:101,localidad_id:501,condicion_iva_id:71
};
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const status={action:'guestStatus'};
const review={action:'guestReview',profile,items};
const quote={lines:finalItems,totalCents:20500,minimumCents:20000,proof:'firma de ensayo',expires:Date.now()+500000,ivaLabel:'Régimen de ensayo'};
const confirm={...review,action:'guestConfirm',accepted:true,proof:quote.proof,expires:quote.expires};
const order={orderId:167,pending:true,stage:'pending',convertedLines:0,totalLines:20};
const receipt={...order,recovered:true};
const empty={orderId:null};
const source='web';
const compiled=new Map();
function fixture(replies=[],active=true){
  const calls=[],modules={},env=active?{NEXT_PUBLIC_GUEST_BRIDGE_V167:'1'}:{};
  const fetch=async(url,args)=>{
    const {method,mode,credentials,cache,redirect,headers,body}=args;
    calls.push({url,method,mode,credentials,cache,redirect,headers,payload:JSON.parse(body)});
    assert(replies.length,'Solicitud inesperada');
    const value=replies.shift();
    if(value instanceof Error)throw value;
    return Response.json(value.body??value,{status:value.status??200});
  };
  const load=name=>{
    if(!modules[name]){
      const file=require.resolve('../src/'+(name.startsWith('@/')?name.slice(2):'app/invitado/'+name)+'.ts');
      if(!compiled.has(file)){
        const code=ts.transpileModule(readFileSync(file,'utf8'),{
          compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
        });
        compiled.set(file,compileFunction(code.outputText,['require','exports','process','fetch'],{filename:file}));
      }
      compiled.get(file)(load,modules[name]={},{env},fetch);
    }
    return modules[name];
  };
  const {pendingRequest,bridgeEnabled,bridgeConfirmRejected,bridgeRequest,bridgeRecovery,expectedStock}=load('./pendingRequest');
  const send=body=>pendingRequest({...body,source,cartId:'f'.repeat(32),vendedor_id:15,cliente_id:99});
  return {pendingRequest,bridgeEnabled,bridgeConfirmRejected,send,calls,bridgeRequest,bridgeRecovery,expectedStock};
}

test('Alta web · una sesión y 20 códigos, 83 unidades y USD 205. Revisión, confirmación y recuperación por estado',async()=>{
  const {send,calls}=fixture([empty,quote,order,receipt,receipt]);
  const result=await send({...review,items:finalItems});
  assert.equal(result.lines.length,20);
  assert.equal(result.lines.reduce((n,row)=>n+row.cantidad,0),83);
  assert.equal(result.lines.reduce((n,row)=>n+row.cantidad*row.unitCents,0),20500);
  assert.equal(result.minimumCents,20000);
  assert.equal((await send(confirm)).orderId,order.orderId);
  assert.deepEqual(await send({...status,items:[]}),receipt);
  // El simulador fuerza un reintento idéntico. El cliente jamás lo hace por su cuenta.
  assert.deepEqual(await send(confirm),receipt);
  assert.deepEqual(calls.map(c=>c.payload),[status,review,confirm,status,confirm]);
  for(const {payload,...request} of calls){
    assert.deepEqual(request,{url:'/compra/operar',method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',
      redirect:'error',headers:{'Content-Type':'application/json','X-Arm-Version':'1510'}});
    assert(!JSON.stringify(payload).match(/"cartId"|"source"|"vendedor_id"|"cliente_id"|"unitCents"|"title"/));
  }
});

test('Alta web · un acuse previo detiene la revisión sin enviar la ficha ni la selección nueva',async()=>{
  const {send,calls}=fixture([receipt]);
  assert.deepEqual(await send(review),{...receipt,priorGuest:true});
  assert.deepEqual(calls.map(x=>x.payload),[status]);
});

test('Alta web · una respuesta perdida solo se concilia por estado. Sesión vacía y acuse incompleto siguen en revisión',async()=>{
  const {send,calls}=fixture([empty,quote,new Error('sin respuesta'),empty,{orderId:167},receipt]);
  await send(review);
  await assert.rejects(send(confirm),/sin respuesta/);
  await assert.rejects(send(status),{code:'REVIEW'});
  await assert.rejects(send(status),{code:'REVIEW'});
  assert.deepEqual(await send(status),receipt);
  assert.deepEqual(calls.map(x=>x.payload),[status,review,confirm,status,status,status]);
  assert(calls.every(x=>x.url==='/compra/operar'));
});

test('Alta web · rechazo definitivo y confirmación incierta requieren tratamientos distintos',async()=>{
  const cases=['MINIMUM','INVALID','CHANGED','STOCK','LIST','EXPIRED','OFF','LIMIT','TEMPORARY','REVIEW','USED','ACCESS'];
  const {send,calls,bridgeConfirmRejected}=fixture([...cases.map(code=>({status:409,body:{code}})),
    {status:502,body:{code:'INVALID'}},{status:429,body:{}},{status:409,body:{code:'OTHER'}}]);
  for(const code of [...cases,'NETWORK','LIMIT','NETWORK']){
    await assert.rejects(send(confirm),{code});
    assert.equal(bridgeConfirmRejected(code),cases.slice(0,6).includes(code));
  }
  assert.equal(calls.length,cases.length+3);
  assert(calls.every(x=>x.url==='/compra/operar'));
});

test('Alta web · sin aceptación, ficha válida y revisión vigente no se confirma. El origen no admite guestOpen',async()=>{
  const {send,calls}=fixture();
  for(const change of [{action:'guestOpen'},{accepted:false},{proof:''},{expires:'texto'},{items:[]},
    {items:[items[0],items[0]]},{profile:{...profile,cliente_id:10}},{items:[{sku:'PROTEC01',cantidad:0}]}])
    await assert.rejects(send({...confirm,...change}),{code:'INVALID'});
  await assert.rejects(send({...confirm,expires:Date.now()-1}),{code:'EXPIRED'});
  assert.deepEqual(calls,[]);
});

test('Alta web · opción inactiva, vínculo de chat y control de stock conservan su ruta original',async()=>{
  const off=fixture([empty],false);
  assert.equal(off.bridgeEnabled(),false);
  await off.send(status);
  assert.equal(off.calls[0].url,'/api/invitado/seleccion');
  const on=fixture([empty,empty,{items}]);
  assert.equal(on.bridgeEnabled(),true);
  const chat={...status,ref:'seleccion-ficticia',version:1};
  await on.pendingRequest(chat);
  const base={source,cartId:'f'.repeat(32),items};
  const adjust={proof:'d'.repeat(64),expires:quote.expires,quantities:[1,2],extra:''};
  await on.send({...confirm,items:finalItems,action:'stockReview'});
  await on.send({...confirm,...adjust,action:'stockApply',expected:items});
  await assert.rejects(on.send({...confirm,action:'alta'}),{code:'INVALID'});
  await assert.rejects(on.send({...confirm,...adjust,action:'stockApply',extra:profile.email}),{code:'INVALID'});
  assert.deepEqual(on.calls.map(c=>c.payload),[chat,{...base,action:'stockReview'},{...base,action:'stockApply',...adjust}]);
  assert(on.calls.every(c=>c.url==='/api/invitado/seleccion'&&!c.headers['X-Arm-Version']));
});

function tab(){
  const data=new Map();
  const store={
    getItem:key=>data.get(key)??null,
    setItem:(key,value)=>data.set(key,value),
    removeItem:key=>data.delete(key)
  };
  const key='prueba.guest',cartId='a'.repeat(32);
  return {data,store,key,cartId,
    submit:(client,body)=>client.bridgeRequest({source,cartId,...body},store,key),
    recover:client=>client.bridgeRecovery(store,key,client.bridgeEnabled())};
}

test('Alta web · tras pérdida de sesión se bloquean confirmar, revisar y cambiar de circuito, incluso al recargar',async()=>{
  const {submit,recover,data,cartId}=tab();
  const first=fixture([empty,quote,new Error('sin respuesta')]);
  assert.equal(recover(first).kind,'none');
  await submit(first,review);
  await assert.rejects(submit(first,confirm),/sin respuesta/);
  assert.deepEqual([...data.values()],[cartId+'.20']);
  const reload=fixture([empty,order]),old=fixture([],false);
  assert.deepEqual(recover(reload),{kind:'status',id:cartId,expected:20});
  assert.deepEqual(recover(old),{kind:'blocked'});
  await assert.rejects(submit(old,status),{code:'REVIEW'});
  assert.deepEqual(old.calls,[]);
  await assert.rejects(submit(reload,status),{code:'REVIEW'});
  for(const body of [review,confirm,{...status,cartId:'f'.repeat(32)},{...review,action:'stockReview'}])
    await assert.rejects(submit(reload,body),{code:'REVIEW'});
  assert.deepEqual(await submit(reload,status),receipt);
  assert.deepEqual(reload.calls.map(c=>c.payload),[status,status]);
});

test('Alta web · dos clics no generan otro pedido y un rechazo definitivo permite una revisión nueva',async()=>{
  const {submit,recover,store,key}=tab();
  const client=fixture([{status:409,body:{code:'CHANGED'}},empty,quote,order]);
  await assert.rejects(submit(client,confirm),{code:'CHANGED'});
  assert.equal(recover(client).kind,'none');
  await submit(client,review);
  const first=submit(client,confirm);
  await assert.rejects(submit(client,confirm),{code:'REVIEW'});
  assert.equal((await first).orderId,order.orderId);
  assert.deepEqual(client.calls.map(c=>c.payload),[confirm,status,review,confirm]);
  const prior=tab();
  prior.store.setItem(key,'f'.repeat(32));
  assert.equal(prior.recover(client).kind,'blocked');
  await assert.rejects(prior.submit(client,review),{code:'REVIEW'});
  assert.equal(client.calls.length,4);
  assert(!JSON.stringify(store.getItem(key+'.bridge167')).includes(profile.email));
});

test('Alta web · consultar un pedido anterior después de REVIEW o USED no consume la selección, incluso tras recargar',async()=>{
  for(const code of ['REVIEW','USED']){
    const {submit,recover,cartId}=tab();
    const client=fixture([empty,{status:409,body:{code}},receipt]);
    await assert.rejects(submit(client,review),{code});
    assert.deepEqual(recover(client),{kind:'status',id:cartId,expected:null});
    assert.deepEqual(await submit(client,status),{...receipt,priorGuest:true});
    const reload=fixture([receipt]);
    assert.deepEqual(await submit(reload,status),{...receipt,priorGuest:true});
    assert.deepEqual(client.calls.map(c=>c.payload),[status,review,status]);
    assert.deepEqual(reload.calls.map(c=>c.payload),[status]);
  }
});

test('Alta web · un acuse de otra cantidad de códigos o en revisión impide vaciar y reenviar el carrito',async()=>{
  for(const wrong of [{...order,totalLines:19},{...order,totalLines:21},
    {...order,stage:'review'},{orderId:167,pending:true,stage:'review'}]){
    const {submit,recover}=tab();
    const client=fixture([wrong]);
    await assert.rejects(submit(client,confirm),{code:'REVIEW'});
    assert.equal(recover(client).expected,20);
    const reload=fixture([{...wrong,recovered:true},receipt]);
    await assert.rejects(submit(reload,status),{code:'REVIEW'});
    await assert.rejects(submit(reload,confirm),{code:'REVIEW'});
    assert.deepEqual(await submit(reload,status),receipt);
    assert.deepEqual(reload.calls.map(c=>c.payload),[status,status]);
  }
});

test('Alta web · un ajuste de stock debe coincidir con los cambios elegidos y conservar el resto de los códigos',async()=>{
  const {submit}=tab();
  const basket=[{sku:'ENSAYO01',cantidad:7},{sku:'ENSAYO02',cantidad:5},{sku:'ENSAYO03',cantidad:2}];
  const expected=[{sku:'ENSAYO01',cantidad:3},{sku:'ENSAYO03',cantidad:2},{sku:'ENSAYO04',cantidad:10}];
  const plan={lines:3,issues:[
    {sku:'ENSAYO01',requested:7,offered:4,step:1},{sku:'ENSAYO02',requested:5,offered:0,step:1}
  ],suggestions:[{sku:'ENSAYO04',step:10}]};
  const bad=[{}, {items:[]},{items:[...expected,expected[0]]},{items:expected.slice(1)},
    {items:[{...expected[0],cantidad:4},...expected.slice(1)]},{items:[...basket]}];
  const client=fixture([...bad,{items:[...expected].reverse()}]);
  const quantities=[3,0],extra='ENSAYO04';
  const choice=client.expectedStock(basket,plan,quantities,extra);
  assert.deepEqual(choice,expected);
  assert.throws(()=>client.expectedStock(basket,plan,[5,0],extra),{code:'INVALID'});
  const body={action:'stockApply',proof:'d'.repeat(64),expires:quote.expires,items:basket,quantities,extra,expected:choice};
  for(const ignored of bad)await assert.rejects(submit(client,body),{code:'INVALID'});
  assert.deepEqual(await submit(client,body),{items:expected});
  assert(client.calls.every(c=>!('expected' in c.payload)));
});
