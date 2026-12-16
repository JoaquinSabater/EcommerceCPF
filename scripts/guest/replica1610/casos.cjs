'use strict';
// Banco de fallas controladas. Rutas, verificación, concurrencia y estados en MySQL temporal reales.
// Sólo se sustituye el proceso externo y la identificación local de las cuentas de ensayo.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomBytes}=require('node:crypto');
const {compileFunction}=require('node:vm');
const path=require('node:path'),ts=require('typescript');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const lines=finalItems.map(({sku,cantidad,title,unitCents:cents})=>({sku,cantidad,title,brand:'Ensayo',model:sku,
  description:title,cents,step:1,subtotal:cents*cantidad}));
const items=lines.map(({sku,cantidad})=>({sku,cantidad}));
const id=()=>randomBytes(16).toString('hex');
const origin='https://carrito.invalid';
const flags={GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',
  GUEST_CART_CHECKOUT:'1',GUEST_CART_ENABLED:'1',NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ORIGIN:origin,
  GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0',
  JWT_SECRET:randomBytes(32).toString('hex')};
module.exports=async(pool,load)=>{
  const {requireGuestLab}=load('@/lib/guestCatalog');
  await requireGuestLab(pool);
  const ddl=readFileSync(path.join(__dirname,'control.sql'),'utf8').replace(/^--.*$/gm,'').trim();
  assert.match(ddl,/^CREATE TABLE carrito_envio_1610 [^;]+;$/);
  await pool.query(ddl);
  let user=38,session=randomBytes(32),signedIn=true,purchase='repeat',effects=0,requestCount=0,reply,override;
  const records=new Map(),seen=[];
  let rawResponse;
  const recorded=(s,orderId)=>records.set(s.cartId,{state:'recorded',orderId});
  const quote=(source=lines)=>({lines:source,totalCents:source.reduce((sum,r)=>sum+r.subtotal,0),canConfirm:true,
    proof:randomBytes(32).toString('hex'),expires:Date.now()+600000});
  const modules={'node:crypto':require('node:crypto'),'@/data/mysql':{db:pool},'./guestCatalog':{requireGuestLab},
    './auth':{},'./guestDifferences':{},'./guestOrder':{GuestIssue:class extends Error{constructor(code){super(code);this.code=code}}},
    './guestSession':{sessionRef:()=>session,activeAccount:async()=>({id:user,account:user+1}),accountEnabled:()=>true},
    './erpTransport168':{exchange1610:async input=>{
      assert.equal(input.session,session.toString('hex'));
      assert.equal(input.customerId,user);
      requestCount++;
      seen.push(input.route);
      if(rawResponse)return rawResponse(input);
      if(input.route==='estado'){
        const {cartId,channel}=input.body;
        assert.deepEqual(Object.keys(input.body).sort(),(channel==='web'?['cartId','channel','items']:
          ['cartId','channel','items','ref','version']).sort());
        return {customerId:override??user,result:records.get(cartId)??{state:'empty'}};
      }
      const result=input.route==='cuenta'?{signedIn}:await reply(input);
      return {customerId:override??user,purchase,result};
    }}};
  for(const name of ['erp168','erpReplica1610','guestApplication']){
    const file=path.join(__dirname,'../../../src/lib',name+'.ts');
    const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
    const out={};
    compileFunction(js.outputText,['require','exports','process'])(k=>{assert(k in modules,k);return modules[k]},out,{env:flags});
    modules['./'+name]=out;
  }
  const {handleGuest}=modules['./guestApplication'];
  const {replicaAccount,replicaStatus}=modules['./erpReplica1610'];
  const web=async(body,confirm=false)=>{
    const req=new Request(origin,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)});
    req.cookies=new Map();
    const response=await handleGuest(req,confirm);
    return response.json();
  };
  const selection=()=>({cartId:id(),items});
  const confirm=(s,q)=>web({...s,proof:q.proof,expires:q.expires,accepted:true},true);
  const s=selection();
  reply=()=>quote();
  flags.GUEST_ERP_V168='0';
  assert.equal((await web(s)).code,'ERP_UNAVAILABLE');
  flags.GUEST_ERP_V168='1';
  assert.equal((await web({...s,customerId:user})).code,'INVALID');
  assert.equal((await web({...s,vendedor:1})).code,'INVALID');
  assert.equal(requestCount,0);
  const q=await web(s);
  assert.equal(q.totalCents,20500);
  assert.equal(q.minimumCents,0);
  assert.equal((await web({...s,proof:q.proof,expires:q.expires},true)).code,'INVALID');
  assert.equal((await confirm(s,{...q,proof:id()+id()})).code,'CHANGED');
  assert.equal((await confirm(s,{...q,expires:q.expires+1})).code,'CHANGED');
  const prior=session;
  session=randomBytes(32);
  assert.equal((await confirm(s,q)).code,'CHANGED');
  session=prior;user++;
  assert.equal((await confirm(s,q)).code,'USED');
  user--;signedIn=false;
  assert.equal((await confirm(s,q)).code,'LOGIN');
  signedIn=true;override=99;
  assert.equal((await confirm(s,q)).code,'ERP_UNAVAILABLE');
  override=undefined;
  console.log('PASS · Banderas, identidad, sesión, importes y prueba de conformidad sin datos comerciales inyectados.');
  reply=async({route})=>{
    assert.equal(route,'confirmar');
    effects++;
    await new Promise(resolve=>setTimeout(resolve,30));
    recorded(s,1201);return {orderId:1201,repeated:false};
  };
  const results=await Promise.all(Array.from({length:6},()=>confirm(s,q)));
  assert.equal(effects,1);
  assert(results.every(v=>v.orderId===1201||v.code==='ERP_PENDING'));
  assert.equal(results.filter(v=>v.repeated===false).length,1);
  assert.deepEqual(await confirm(s,q),{orderId:1201,repeated:true});
  assert.deepEqual(await web(s),{orderId:1201,recovered:true});
  assert.equal(effects,1);
  console.log('PASS · Seis confirmaciones concurrentes, un envío y un acuse. Recuperación y repetición sin reenvío.');
  const lost=selection();
  reply=()=>quote();
  const receipt=await web(lost);
  reply=()=>{effects++;throw Error('Interrupción')};
  assert.equal((await confirm(lost,receipt)).code,'ERP_PENDING');
  assert.equal((await confirm(lost,receipt)).code,'ERP_PENDING');
  assert.equal((await web(lost)).code,'ERP_PENDING');
  reply=()=>quote();
  assert.equal((await web({...lost,action:'recover'})).code,'ERP_PENDING');
  assert.equal((await confirm(lost,receipt)).code,'ERP_PENDING');
  assert.equal(effects,2);
  recorded(lost,1202);
  assert.deepEqual(await web({...lost,action:'recover'}),{orderId:1202,recovered:true});
  const history=selection();
  session=randomBytes(32);
  recorded(history,8201);
  signedIn=false; // Ya no se puede cotizar. El estado aún admite la sesión del titular.
  seen.length=0;
  assert.deepEqual(await web({...history,action:'recover'}),{orderId:8201,recovered:true});
  assert.deepEqual(seen,['estado']);
  recorded(history,8202);
  assert.equal((await web({...history,action:'recover'})).code,'ERP_PENDING');
  signedIn=true;
  const empty=selection();
  assert.deepEqual(await web({...empty,action:'recover'}),{state:'empty',canConfirm:false});
  assert.equal((await confirm(empty,receipt)).code,'CHANGED');
  records.set(empty.cartId,{state:'pending'});
  assert.equal((await web(empty)).code,'ERP_PENDING');
  assert.equal((await web({...empty,action:'recover'})).code,'ERP_PENDING');
  for(const bad of [{state:'pending',code:'INVALID',canConfirm:false},{state:'unknown'},{state:'empty',orderId:122},{state:'recorded'},{state:'recorded',orderId:-1}]){
    records.set(empty.cartId,bad);
    assert.equal((await web({...empty,action:'recover'})).code,'ERP_UNAVAILABLE');
  }
  for(const code of ['INVALID','LOGIN','ACCOUNT']){
    rawResponse=()=>({code,canConfirm:false});
    assert.deepEqual(await web({...empty,action:'recover'}),{code});
  }
  rawResponse=()=>({result:{state:'empty'}});
  assert.equal((await web({...empty,action:'recover'})).code,'ERP_UNAVAILABLE');
  rawResponse=undefined;
  for(const unknown of [{code:'CHECK',canConfirm:false},{code:'INVALID',canConfirm:false,extra:1},null]){
    const x=selection();
    reply=()=>quote();
    const a=await web(x);
    if(!unknown)rawResponse=({route})=>route==='confirmar'?{code:'INVALID'}:
      route==='estado'?{customerId:user,result:{state:'empty'}}:{customerId:user,purchase,result:{signedIn:true}};
    else reply=()=>unknown;
    assert.equal((await confirm(x,a)).code,'ERP_PENDING');
    rawResponse=undefined;
    assert.equal((await web({...x,action:'recover'})).code,'ERP_PENDING');
  }
  console.log('PASS · Histórico sin compra ni fila local. Sólo estado. Conflictos, vacío, pendiente, errores sin identidad y cierre incierto.');
  const ambiguous=selection();
  reply=()=>({code:'REVIEW'});
  assert.equal((await web(ambiguous)).code,'ERP_PENDING');
  recorded(ambiguous,1203);
  assert.equal((await web({...ambiguous,action:'recover'})).orderId,1203);
  console.log('PASS · Corte, conciliación y cotización sin acuse conservan el bloqueo hasta recuperar el comprobante.');
  for(const difference of [{kind:'stock',offered:0},{kind:'price',unitCents:235},{kind:'step',step:4},{kind:'unavailable'}]){
    const sale=selection();
    reply=()=>quote();
    const ticket=await web(sale);
    const change={sku:items[0].sku,...difference};
    reply=()=>({code:'DIFFERENCES',canConfirm:false,differences:[change]});
    assert.deepEqual(await confirm(sale,ticket),{code:'DIFFERENCES',differences:[change]});
    assert.equal((await confirm(sale,ticket)).code,'CHANGED');
  }
  const expired=selection();
  reply=()=>quote();
  const ticket=await web(expired);
  reply=()=>({code:'EXPIRED',canConfirm:false});
  assert.equal((await confirm(expired,ticket)).code,'EXPIRED');
  assert.equal((await confirm(expired,ticket)).code,'CHANGED');
  for(const partial of [{totalCents:15400},{proof:'bad'},{lines:[...lines].reverse()},{expires:Date.now()-1}]){
    reply=()=>({...quote(),...partial});
    assert.equal((await web(selection())).code,'ERP_UNAVAILABLE');
  }
  purchase='first';
  const one={cartId:id(),items:items.slice(0,1)};
  reply=()=>quote(lines.slice(0,1));
  const small=await web(one);
  assert.equal(small.canConfirm,false);
  assert.equal(small.minimumCents,20000);
  assert.equal((await confirm(one,small)).code,'CHANGED');
  purchase='repeat';
  assert.equal((await web(one)).canConfirm,true);
  console.log('PASS · Precio, stock, múltiplo, baja, expiración, respuestas inconsistentes y mínimo según clasificación simulada.');
  const wa={channel:'whatsapp',customerId:user,items,cartId:id(),link:{series:id(),version:2,ref:id()+id()}};
  const policy={first:20000,repeat:0,key:randomBytes(32),req:{},beforeConfirm:async()=>{}};
  const waCall=(action,extra={})=>replicaAccount({...wa,action,...extra},policy);
  reply=({route,body})=>{
    assert.equal(route,'seleccion');
    assert.deepEqual(body,{ref:wa.link.ref,version:2,action:'review'});
    return quote();
  };
  const wq=await waCall('review');
  const accept={proof:wq.proof,expires:wq.expires,accepted:true};
  await assert.rejects(replicaAccount({...wa,action:'confirm',...accept,link:{...wa.link,version:3}},policy),{code:'USED'});
  reply=({body})=>{
    assert.deepEqual(body,{action:'confirm',ref:wa.link.ref,version:2,...accept});
    return {orderId:999}; // Falta la confirmación de registro exigida por el contrato.
  };
  await assert.rejects(waCall('confirm',accept),{code:'ERP_PENDING'});
  assert.equal((await replicaStatus(wa,policy)).recoveryRequired,true);
  recorded(wa,1204);
  assert.equal((await waCall('recover')).orderId,1204);
  assert.equal((await replicaStatus(wa,policy)).orderId,1204);
  assert.equal((await pool.query('SELECT COUNT(*) AS n FROM pedido_preliminar'))[0][0].n,0);
  console.log('PASS · Referencia WhatsApp vinculada, rechazo de versión cruzada, acuse incompleto y recuperación. Cero preliminares locales.');
};
