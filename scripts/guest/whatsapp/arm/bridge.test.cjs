'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHmac,randomBytes} = require('node:crypto');
const arm=require('./index.cjs');
const fixture=require('./selecciones.json');
const ctx={series:'a'.repeat(32),subject:'b'.repeat(32),revision:2};
const origin='https://127.0.0.1:8443';
const capture={prospectId:501,commerce:'f'.repeat(32),origin:'web',originRef:'d'.repeat(32)};
test('Registro y cotización conservan los identificadores internos y el origen',()=>{
  const first=arm.command('register',{...ctx,capture});
  assert.deepEqual(first,{action:'register',...ctx,capture});
  assert.deepEqual(arm.issue({...ctx,capture}).capture,first.capture);
  for(const change of [{prospectId:0},{origin:'sin_fuente'},{commerce:null},{originRef:'x'},{sellerId:1}]){
    for(const action of ['register','issue'])
      assert.throws(()=>arm.command(action,{...ctx,capture:{...capture,...change}}),/CAPTURE/);
  }
  for(const action of ['register','issue'])
    assert.throws(()=>arm.command(action,{...ctx,capture,accountId:41}),/ACCOUNT/);
  assert.throws(()=>arm.command('register',ctx),/CAPTURE/);
});
test('Los identificadores del prospecto solo viajan en la solicitud interna',async()=>{
  const {input,checked,issued}=setup();
  const snapshot=arm.capture({...input,capture});
  const result=await arm.attach({snapshot,checked,origin,secret:randomBytes(32),transport:async(_,r)=>{
    assert.deepEqual(JSON.parse(r.body).capture,capture);
    return issued;
  }});
  for(const key of [capture.commerce,capture.originRef,'prospectId','capture',ctx.series,ctx.subject]){
    assert(!result.text.includes(key)&&!result.payload.includes(key));
  }
});
function setup(){
  const start=Date.now()-100;
  const items=fixture.finalItems.map(({sku,cantidad,unitCents},i)=>({
    sku,cantidad,centavos:unitCents,articulo:i<10?'Metalizado':'Strass',marca:'Muestra',modelo:sku,
    key:i<10?'camara-03':'camara-05',minimo:1,pos:i+1
  }));
  const refs=items.map(x=>x.sku),lines=items.map(x=>[x.sku,x.centavos]);
  const caption='Muestra sin valor comercial',filename='ensayo.pdf',phone='SIMULADO';
  const cat={items,refs,request:{category:'visual122'},cotizacion125:true,sinPrecio:false,
    until:start+3600000,start,batch:lines,caption,listId:'c'.repeat(64)};
  const prepared={listo:true,sinPrecio:false,lines,filename,caption,keys:['camara-03','camara-05']};
  const payload=JSON.stringify({type:'document',document:{id:'12345',filename,caption},
     messaging_product:'whatsapp',recipient_type:'individual',to:phone});
  const outgoing={text:caption,payload,phone,armRefs:refs,paseMotivo:'',bajaSolicitada:false};
  const input={...ctx,cat,recipient:phone,requested:true,verifiedChat:true};
  const issued={revision:2,expires:start+3600000,url:origin+'/invitado/seleccion#'+'e'.repeat(64)};
  return {input,checked:{cat,prepared,outgoing},issued,snapshot:arm.capture(input)};
}
test('Dos propuestas de 20 variantes, una sola corrección',()=>{
  for(const [items,units,amount] of [[arm.initialItems,81,20000],[arm.finalItems,83,20500]]){
    assert.equal(items.length,20);
    assert.equal(items.reduce((a,x)=>a+x.cantidad,0),units);
    assert.equal(items.reduce((a,x)=>a+x.cantidad*x.unitCents,0),amount);
  }
  assert.deepEqual(arm.issue(ctx).items,fixture.finalItems);
  assert.deepEqual(arm.finalItems.slice(0,-1),arm.initialItems.slice(0,-1));
});
test('Cotejo del documento y firma exacta sin enviar por red',async()=>{
  const {snapshot,checked,issued}=setup();
  const secret=randomBytes(32);
  let calls=0;
  const result=await arm.attach({snapshot,checked,issued,origin,secret,transport:async(path,request)=>{
    calls++;
    assert.equal(path,'/api/invitado/arm');
    assert.deepEqual(JSON.parse(request.body),arm.issue(ctx));
    assert.equal(request.headers['x-cpf-signature'],createHmac('sha256',secret).update(request.headers['x-cpf-time']+'.'+request.body).digest('hex'));
    return issued;
  }});
  assert.equal(calls,1);
  assert.equal(JSON.parse(result.payload).document.caption,'Muestra sin valor comercial\n\nRevisar mi selección\n'+issued.url);
  assert.equal(JSON.parse(result.payload).document.id,'12345');
  assert.equal(checked.outgoing.text,'Muestra sin valor comercial');
});
test('Sin duplicados, cantidades inciertas, omisiones o recortes',()=>{
  const {input}=setup();
  for(const change of [x=>x[0].cantidad=0,x=>x[0].aproximada=true,x=>x[0].cantidad=1.5,x=>x[0].cantidad=10000,
    x=>x.push(x[0]),x=>x.pop(),x=>x[0].sku=x[1].sku,x=>x[0].minimo=10]){
    const next=structuredClone(input);
    change(next.cat.items);
    assert.throws(()=>arm.capture(next));
  }
  assert.throws(()=>arm.issue({...ctx,items:[...arm.finalItems,arm.initialItems[0]]}),/LIMIT/);
  assert.throws(()=>arm.issue({...ctx,items:[arm.initialItems[0],arm.initialItems[0]]}),/SKU/);
});
test('Sin solicitud o titular verificado, documento retenido o selección modificada, no emitir',()=>{
  const {input,snapshot,checked}=setup();
  assert.throws(()=>arm.capture({...input,requested:false}),/CONSENT/);
  assert.throws(()=>arm.capture({...input,verifiedChat:false}),/CONSENT/);
  for(const change of [x=>x.prepared.listo=false,x=>x.outgoing.phone='OTRO',x=>x.outgoing.paseMotivo='humano',
    x=>x.outgoing.bajaSolicitada=true,x=>x.cat.items[0].cantidad++,x=>x.cat.items[0].centavos++,
    x=>x.prepared.lines=[],x=>x.prepared.keys=[],x=>x.outgoing.armRefs=[]]){
    const next=structuredClone(checked);
    change(next);
    assert.throws(()=>arm.fromChecked(snapshot,next));
  }
  assert.throws(()=>arm.fromChecked(snapshot,checked,input.cat.start+90001),/STALE/);
});
test('El enlace y el documento deben corresponder a la misma revisión y al origen de prueba',()=>{
  const {issued}=setup();
  const show=updates=>arm.caption({origin,issued:{...issued,...updates},revision:2,caption:'Documento'});
  for(const update of [{revision:1},{expires:Date.now()-1},{url:'https://otro.invalid'+issued.url.slice(origin.length)},{url:issued.url+'?dato=1'}])
    assert.throws(()=>show(update));
  assert.throws(()=>arm.caption({origin,issued,revision:2,caption:'x'.repeat(1020)}),/LENGTH/);
});
test('Las acciones emiten sólo los campos de su contrato',()=>{
  for(const action of ['status','revoke','code'])assert.deepEqual(arm.command(action,{...ctx,accountId:123}),{action,...ctx});
  assert.throws(()=>arm.command('renew',ctx),/GENERATION/);
  assert.deepEqual(arm.command('renew',{...ctx,generation:1}),{action:'renew',...ctx,generation:1});
  assert.throws(()=>arm.command('bind',ctx),/ACCOUNT/);
  assert.equal(arm.command('bind',{...ctx,accountId:123}).accountId,123);
});
