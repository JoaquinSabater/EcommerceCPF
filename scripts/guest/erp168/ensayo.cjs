'use strict';
// Ejecutar con node --test scripts/guest/erp168/ensayo.cjs. Sin configuración
// heredada. Un único servidor transitorio, ligado a la interfaz local.
const {test}=require('node:test');
const {createServer}=require('node:http');
const {randomBytes}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const lines=finalItems.map(({sku,cantidad,title,unitCents})=>({sku,cantidad,title,description:title,brand:'Ensayo',
  model:'Modelo',step:1,cents:unitCents,subtotal:cantidad*unitCents}));
const policy={key:randomBytes(32),first:20000,repeat:0};
const env={GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',GUEST_CART_CHECKOUT:'1'};
const modules={'node:crypto':require('node:crypto')};
for(const file of ['erpTransport168','erp168']){
  const source=readFileSync(require.resolve('../../../src/lib/'+file+'.ts'),'utf8');
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  const out={};
  compileFunction(js.outputText,['require','exports','process'])(key=>{assert(Object.hasOwn(modules,key));return modules[key]},out,{env});
  modules['./'+file]=out;
}
const {erpAccount}=modules['./erp168'];
const ref=()=>randomBytes(16).toString('hex');
const input=channel=>({channel,items,customerId:141,cartId:ref(),...(channel==='whatsapp'?{link:{series:ref(),version:1}}:{})});
const invoke=(i,action,extras={})=>erpAccount({...i,action,...extras},policy);
const ticket=({proof,expires})=>({proof,expires});
async function bench(run){
  const receipts=new Map(),calls=[];
  const scenario={receipts,calls,purchase:'repeat',reply:null};
  const server=createServer(async (req,res)=>{
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const data=JSON.parse(raw);
    const {operation,customerId,selection,channel,action,schema}=data;
    calls.push(data);
    const echo={operation,customerId,selection,channel,action,schema};
    if(req.url!=='/account/168'||req.method!=='POST'||req.headers.cookie||req.headers.authorization){
      res.writeHead(400);res.end();return;
    }
    const send=(v)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({...echo,...v}))};
    if(scenario.reply&&scenario.reply(data,send,res))return;
    const prior=receipts.get(operation);
    if(prior){
      if(prior.selection!==selection)return send({state:'denied',reason:'USED'});
      return send({state:'recorded',orderId:prior.id,repeated:true,revision:'r1'});
    }
    if(action==='status')return send({state:'empty'});
    if(action==='review')return send({state:'quote',purchase:scenario.purchase,allowed:true,currency:'USD',
      revision:'r1',expires:Date.now()+800000,lines,totalCents:20500,...scenario.quote});
    if(action!=='confirm'||data.revision!=='r1')return send({state:'denied',reason:'CHANGED'});
    const id=receipts.size+1;
    receipts.set(operation,{id,selection});
    if(scenario.lose){res.destroy();return}
    send({state:'recorded',orderId:id,revision:'r1',repeated:false});
  });
  try{
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    env.GUEST_ERP_168_LAB_PORT=String(server.address().port);
    await run(scenario);
  }finally{
    delete env.GUEST_ERP_168_LAB_PORT;
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
test('Sin puerto de laboratorio se cierra el paso',async()=>{
  await assert.rejects(invoke(input('web'),'review'),{code:'ERP_UNAVAILABLE'});
});
for(const channel of ['web','whatsapp']){
  test(channel+' · 20 protectores, 83 unidades, USD 205. Cinco confirmaciones, un solo registro',()=>bench(async s=>{
    const i=input(channel);
    const quote=await invoke(i,'review');
    assert.equal(quote.minimumCents,0);
    assert.equal(quote.lines.length,20);
    assert.equal(quote.totalCents,20500);
    assert.equal(quote.lines.reduce((n,l)=>n+l.cantidad,0),83);
    const responses=await Promise.all(Array.from({length:5},()=>invoke(i,'confirm',ticket(quote))));
    assert.equal(responses.filter(r=>!r.repeated).length,1);
    assert(responses.every(r=>r.orderId===1));
    assert.equal(s.receipts.size,1);
    assert(s.calls.every(c=>!('proof'in c||'expires'in c||'seller'in c||'totalCents'in c)));
    assert.deepEqual(s.calls.find(x=>x.action==='confirm').items,items);
    await assert.rejects(invoke({...i,customerId:222},'review'),{code:'USED'});
    await assert.rejects(invoke({...i,items:items.slice(1)},'review'),{code:'USED'});
  }));
  test(channel+' · se corta la conexión tras registrar y se recupera el mismo preliminar',()=>bench(async s=>{
    const i=input(channel);
    s.lose=true;
    const quote=await invoke(i,'review');
    await assert.rejects(invoke(i,'confirm',ticket(quote)),{code:'ERP_PENDING'});
    assert.deepEqual(await invoke(i,'review'),{orderId:1,recovered:true});
    assert.deepEqual(await invoke(i,'confirm',{proof:quote.proof,expires:1}),{orderId:1,repeated:true});
    assert.equal(s.calls.filter(x=>x.action==='confirm').length,1);
  }));
}
test('Cambios de condición, stock, cuenta, vencimiento o firma no crean pedidos',()=>bench(async s=>{
  const i=input('web'),q=await invoke(i,'review');
  for(const override of [{revision:'r2'},{purchase:'first'}]){
    s.quote=override;
    await assert.rejects(invoke(i,'confirm',ticket(q)),{code:'CHANGED'});
  }
  s.quote={};
  for(const code of ['STOCK','ACCOUNT']){
    s.reply=(v,send)=>{if(v.action==='review'){send({state:'denied',reason:code});return true}};
    await assert.rejects(invoke(i,'confirm',ticket(q)),{code});
  }
  s.reply=null;
  await assert.rejects(invoke(i,'confirm',{...ticket(q),expires:1}),{code:'EXPIRED'});
  await assert.rejects(invoke(i,'confirm',{...ticket(q),proof:'0'.repeat(64)}),{code:'CHANGED'});
  await assert.rejects(invoke(input('web'),'confirm',ticket(q)),{code:'CHANGED'});
  assert.equal(s.calls.filter(x=>x.action==='confirm').length,0);
}));
test('No mezclar monedas, precios, modelos, subtotales, destinatarios ni referencias',()=>bench(async s=>{
  const i=input('web');
  for(const bad of [{currency:'ARS'},{lines:lines.slice(1)},{lines:[...lines].reverse()},{allowed:false},{totalCents:42},
    {expires:1},{revision:''},{purchase:'unknown'},{customerId:991},{channel:'whatsapp'},{selection:ref()},{operation:ref()},
    {action:'confirm'},{lines:lines.map(l=>({...l,cents:0}))},{lines:lines.map(l=>({...l,subtotal:l.subtotal+1}))}]){
    s.quote=bad;
    await assert.rejects(invoke(i,'review'),{code:'ERP_UNAVAILABLE'});
  }
  assert.equal(s.receipts.size,0);
}));
test('Respuestas pendientes, errores de transporte y confirmación sin acuse válido',()=>bench(async s=>{
  const i=input('web'),q=await invoke(i,'review');
  s.reply=(_,send)=>{send({state:'pending'});return true};
  await assert.rejects(invoke(i,'confirm',ticket(q)),{code:'ERP_PENDING'});
  for(const code of [302,500,200]){
    s.reply=(_,send,res)=>{res.writeHead(code,code===302?{location:'/otro'}:{'content-type':'application/json'});
      res.end(code===200?'X'.repeat(524289):'{}');return true};
    await assert.rejects(invoke(i,'review'),{code:'ERP_UNAVAILABLE'});
  }
  s.reply=(v,send)=>{if(v.action==='confirm'){send({state:'recorded',orderId:7,revision:'otra',repeated:false});return true}};
  await assert.rejects(invoke(i,'confirm',ticket(q)),{code:'ERP_PENDING'});
  assert.equal(s.receipts.size,0);
}));
