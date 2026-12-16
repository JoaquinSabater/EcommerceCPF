'use strict';
// Rutas de la tienda con borrador y servicios sintéticos. Sin red ni base compartida.
const assert=require('node:assert/strict');
const test=require('node:test');
const {randomBytes}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {compileFunction}=require('node:vm');
const {NextRequest,NextResponse}=require('next/server');
const ts=require('typescript');
const arm=require('../whatsapp/arm/index.cjs');
const {finalItems}=require('../whatsapp/arm/selecciones.json');
const random=()=>randomBytes(16).toString('hex');
const origin='https://carrito.invalid';
const cookie165='__Secure-cpf-cuenta';
const account={id:38,account:9,doc:'30000003308'};
function scenario(erp,status={}){
  const flags={GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',
    GUEST_CART_CHECKOUT:'1',GUEST_CART_ENABLED:'1',NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ORIGIN:origin,
    GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0',
    GUEST_WHATSAPP_V155:'1',GUEST_ARM_V156:'1',GUEST_ARM_SECRET:random(),JWT_SECRET:random()};
  const session=random()+random();
  const db={transaction:false,saved:null,
    getConnection:async()=>db,
    async beginTransaction(){assert(!db.transaction);db.transaction=true;db.current=structuredClone(db.saved)},
    async commit(){db.saved=db.current},
    async rollback(){},
    release(){db.transaction=false},
    async execute(sql,args){
      assert(db.transaction);
      if(sql.startsWith('SELECT serie,titular,enlace,estado FROM carrito_wa_borradores')){
        const d=db.current;
        return [d&&[d.enlace,d.serie].includes(args[0])?[structuredClone(d)]:[]];
      }
      if(sql.startsWith('INSERT INTO carrito_wa_borradores')){
        assert(!db.current);
        const [serie,titular,enlace,estado]=args;
        db.current={serie,titular,enlace,estado:JSON.parse(estado)};
        return [{affectedRows:1}];
      }
      if(sql.startsWith('UPDATE carrito_wa_borradores')){
        const [enlace,estado,serie,titular]=args;
        assert.equal(serie,db.current.serie);assert.equal(titular,db.current.titular);
        db.current={serie,titular,enlace,estado:JSON.parse(estado)};
        return [{affectedRows:1}];
      }
      if(sql.includes(' AS available FROM ('))return [finalItems.map(({sku,unitCents:cents})=>({sku,cents,available:9999,step:1}))];
      if(sql.startsWith('SELECT cliente_id,pedido_id FROM carrito_invitado_acuses'))return [[]];
      throw Error('Consulta inesperada');
    }
  };
  const modules={
    'node:crypto':require('node:crypto'),'node:util':require('node:util'),'next/server':{NextRequest,NextResponse},
    '@/data/mysql':{db},'./guestCatalog':{requireGuestLab:async()=>{},isGuestSku:s=>/^[A-Z0-9]{7,30}$/.test(s),
      project:r=>r,activeList:async()=>({prices:new Map(finalItems.map(r=>[r.sku,{cents:r.unitCents,step:1}]))})},
    './guestPending':{},'./stockFlow':{},'./guestStock':{},'./rate-limit':{getRateLimiter:()=>({check:()=>({allowed:true})})},
    './armMode':{},'@/app/api/auth/login/route':{},'./auth':{verifyAuth:()=>({})},'./guestDifferences':{},
    './guestOrder':{},'./cartStore':{},'./armOpportunity':{opportunityStatus:async()=>null,captureOpportunity:async()=>{}},
    './guestSession':{cookie165,accountEnabled:()=>true,sessionRef:req=>req.cookies.has(cookie165)?Buffer.from(session,'hex'):null,
      activeAccount:async(_tx,req)=>req.cookies.get(cookie165)?.value===session?account:null},
    './erpReplica1610':{replicaStatus:async()=>status,
      replicaAccount:async input=>({reviewed:input.action==='review',count:input.items.length})},
    './erpTransport168':{event1611:async input=>{
      assert(!db.transaction&&db.saved,'No consultar el servicio antes de persistir la selección');
      return erp(input);
    }},
  };
  for(const name of ['erp168','waDraft','waReplica1611','waSelection']){
    const file=path.join(__dirname,'../../../src/lib',name+'.ts');
    const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
    const out={};
    compileFunction(js.outputText,['require','exports','process'])(k=>{assert(k in modules,k);return modules[k]},out,{env:flags});
    modules['./'+name]=out;
  }
  const {armSelection,customerSelection}=modules['./waSelection'];
  const ids={series:random(),subject:random(),revision:1};
  const post=payload=>armSelection(new NextRequest(origin+'/api/invitado/arm',arm.signed(payload,flags.GUEST_ARM_SECRET)));
  const route=(body,signed=true)=>{
    const req=new NextRequest(origin+'/api/invitado/seleccion',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
    if(signed)req.cookies.set(cookie165,session);
    return customerSelection(req);
  };
  return {ids,post,route,db,flags,session};
}

async function issue(s,known=false){
  const data=known?{...s.ids,accountId:account.id}:
    {...s.ids,capture:{prospectId:7,commerce:random(),origin:'web',originRef:random()}};
  const issued=await s.post(arm.issue(data));
  assert.equal(issued.status,200);
  const url=new URL((await issued.json()).url);
  assert.equal(url.origin,origin);
  return url.hash.slice(1);
}

test('20 códigos de cuenta. Sólo la sesión del comprador vincula y revisa después del guardado',async()=>{
  const requests=[];
  const s=scenario(input=>{requests.push(input);return {ok:true}});
  const ref=await issue(s,true);
  assert.equal(await issue(s,true),ref);
  assert.equal(requests.length,0);
  const open={action:'open',ref};
  assert.equal((await s.route(open,false)).status,401);
  assert.equal((await s.route({...open,customerId:account.id})).status,400);
  assert.equal(requests.length,0);
  const draft=await (await s.route(open)).json();
  assert.deepEqual(draft.items,finalItems);
  const review=await (await s.route({action:'review',version:draft.version,ref})).json();
  assert.deepEqual(review,{reviewed:true,count:20});
  assert.equal(requests.length,2);
  for(const r of requests)assert.deepEqual(r,{action:'link',ref,session:s.session});
});

test('Un enlace nunca abre ni cotiza si el servicio no valida la sincronización',async()=>{
  const s=scenario(()=>({ok:true,extra:true}));
  const ref=await issue(s,true);
  assert.equal((await s.route({action:'open',ref})).status,503);
  assert.equal((await s.route({action:'review',ref,version:1})).status,503);
  s.flags.GUEST_REPLICA_V1610=s.flags.NEXT_PUBLIC_GUEST_REPLICA_V1610='0';
  assert.equal((await s.route({action:'open',ref})).status,409);
});

test('Prospecto a cuenta. OTP privado, CRM, corte y reanudación sin cambiar intención',async()=>{
  const events=[];
  const otp=String(require('node:crypto').randomInt(10000000,100000000));
  let stop=true;
  const s=scenario(input=>{
    events.push(input.action);
    if(input.action==='emitirCodigo')return {code:otp};
    if(input.action==='verify')return input.code===otp?{verified:true,version:1}:{code:'INVALID'};
    if(input.action==='useAccount'){
      assert.equal(input.version,1);
      if(stop){stop=false;throw Error('Simular corte tras vinculación en el ERP')}
      return {linked:true,version:2};
    }
    if(input.action==='link')return {ok:true};
    throw Error('Evento inesperado');
  });
  const ref=await issue(s);
  const original=s.db.saved.estado;
  const command=arm.command('accountCode',s.ids);
  assert.equal((await s.post({...command,subject:random()})).status,404);
  assert.equal((await s.route({action:'accountCode',ref})).status,400);
  assert.deepEqual(await (await s.post(command)).json(),{code:otp});
  const open={action:'open',ref};
  const claim={action:'useAccount',version:1,ref};
  assert.equal((await s.route(claim)).status,403);
  assert.equal((await s.route({action:'verify',code:otp,ref},false)).status,401);
  assert.equal((await s.route({action:'verify',code:'00000000',ref})).status,401);
  const checked=await s.route({action:'verify',code:otp,ref});
  assert.deepEqual(await checked.json(),{verified:true,version:1});
  assert.equal(s.db.saved.estado.otp,undefined);
  assert.equal((await s.route({...claim,version:2})).status,409);
  assert.equal((await s.route(claim)).status,503);
  assert.equal((await s.route(open,false)).status,401);
  assert.equal((await s.route({action:'signup',version:1,ref})).status,403);
  assert.deepEqual(await (await s.route(open)).json(),{verified:true,version:1});
  const linked=await s.route(claim);
  assert.equal(linked.status,200);
  const body=await linked.json();
  assert.equal(body.account,true);
  assert.equal(body.version,2);
  assert.deepEqual(body.items,finalItems);
  assert.deepEqual(await (await s.route(open)).json(),body);
  const state=s.db.saved.estado;
  assert.equal(state.existingFrom,original.arm.prospectId);
  assert.equal(state.intent,original.intent);
  assert.equal(state.issued,original.issued);
  assert.equal(state.accountId,account.id);
  assert.equal(state.arm,undefined);
  assert.equal(state.replicaClaim,undefined);
  assert.deepEqual(events,['emitirCodigo','verify','verify','useAccount','useAccount','link','link']);
  state.items[0].cantidad++;
  assert.equal((await s.route(open)).status,409);
});

test('No se vincula por discrepancia de CRM, respuesta incompleta o sesión vencida',async()=>{
  for(const response of [{code:'ACCOUNT'},{linked:true},{linked:true,version:1},{linked:true,version:2,vendor:1}]){
    const s=scenario(input=>input.action==='verify'?{verified:true,version:1}:response);
    const ref=await issue(s);
    await s.route({action:'verify',ref,code:'00000000'});
    const claim={action:'useAccount',ref,version:1};
    assert.equal((await s.route(claim,false)).status,401);
    assert.equal((await s.route(claim)).status,response.code?403:503);
    assert.equal(s.db.saved.estado.accountId,null);
    assert.equal(s.db.saved.estado.existingFrom,undefined);
    assert.equal(s.db.saved.estado.arm.prospectId,7);
  }
});

test('Revocación durante la vinculación. No completar el cambio sobre una versión anterior',async()=>{
  const s=scenario(async input=>{
    if(input.action==='verify')return {verified:true,version:1};
    if(input.action==='useAccount'){
      assert.equal((await s.post(arm.command('revoke',s.ids))).status,200);
      return {linked:true,version:2};
    }
    throw Error('Evento inesperado');
  });
  const ref=await issue(s);
  assert.equal((await s.route({action:'verify',ref,code:'00000000'})).status,200);
  assert.equal((await s.route({action:'useAccount',ref,version:1})).status,409);
  assert.equal(s.db.saved.estado.revoked,true);
  assert.equal(s.db.saved.estado.accountId,null);
  assert.equal((await s.route({action:'open',ref})).status,404);
});

test('Si falla el vínculo, la apertura sólo puede devolver un acuse histórico autenticado',async()=>{
  for(const status of [{orderId:19},{recoveryRequired:true},{}]){
    const s=scenario(()=>{throw Error('Sin clasificación comercial actual')},status);
    const ref=await issue(s,true);
    const result=await (await s.route({action:'open',ref})).json();
    assert.deepEqual(result,status.orderId?{orderId:19,recovered:true}:{code:'ERP_UNAVAILABLE'});
    assert.equal((await s.route({action:'review',ref,version:1})).status,503);
  }
});

test('Sólo la versión vigente del ERP y un código de ocho dígitos permiten continuar',async()=>{
  for(const [answer,status] of [[{verified:true},503],[{verified:true,version:2},409],
    [{code:'INVALID',canConfirm:false},401],[{verified:true,version:1,extra:1},503]]){
    let calls=0;
    const s=scenario(()=>{calls++;return answer});
    const ref=await issue(s);
    assert.equal((await s.route({action:'verify',ref,code:'000000'})).status,401);
    assert.equal(calls,0);
    assert.equal((await s.route({action:'verify',ref,code:'00000000'})).status,status);
    assert.equal(calls,1);
    assert.equal(s.db.saved.estado.replicaClaim,undefined);
    assert.equal(s.db.saved.estado.accountId,null);
  }
});
