'use strict';
// Rutas reales del servidor de WhatsApp y borradores en memoria. Sin ERP, Meta ni MySQL externos.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {createHmac,randomBytes}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {compileFunction}=require('node:vm');
const {NextRequest}=require('next/server');
const ts=require('typescript');
const {finalItems}=require('./guest/whatsapp/arm/selecciones.json');
const items=finalItems.map(({sku,cantidad})=>({sku,cantidad}));
const origin='https://ensayo.invalid';
const random=()=>randomBytes(16).toString('hex');
const series=random(),subject=random(),customerId=41,prospectId=54;
const capture={series,subject,revision:1};
const syntheticDocument='0'.repeat(11);
const compiled=new Map();
function lab(){
  const env={GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',GUEST_ACCOUNT_V165:'1',NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',
    NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ENABLED:'1',GUEST_WHATSAPP_V155:'1',
    GUEST_CART_ORIGIN:origin,GUEST_CART_CHECKOUT:'1',GUEST_ARM_V156:'1',GUEST_FIRST_MIN_CENTS:'20000',
    GUEST_REPEAT_MIN_CENTS:'0',GUEST_ARM_SECRET:random(),JWT_SECRET:random()};
  const api={set mode(on){env.GUEST_ERP_V168=env.NEXT_PUBLIC_GUEST_ERP_V168=on?'1':'0'},
    set replica(on){env.GUEST_REPLICA_V1610=env.NEXT_PUBLIC_GUEST_REPLICA_V1610=on?'1':'0'},
    set bridge(on){env.NEXT_PUBLIC_GUEST_BRIDGE_V167=on?'1':'0'},guests:[],stock:[],
    account:customerId,auth:97,match:true,calls:[],callsCRM:0,orderId:null,writes:[],inTx:0};
  const db={getConnection:async()=>({
    async beginTransaction(){api.inTx++},async commit(){},async rollback(){},release(){api.inTx--},
    async execute(sql,args){
      if(sql.startsWith('SELECT serie,titular,enlace,estado')){
        const d=api.draft;
        if(!d||args[0]!==d[sql.includes('enlace=?')?'enlace':'serie'])return [[]];
        return [[{...d,estado:JSON.stringify(d.state)}]];
      }
      if(sql.includes('FROM arm_oportunidades')){
        assert.match(sql,/JOIN arm_mapa_crm/);assert.match(sql,/r.cuit/);
        assert.deepEqual(args,[series,subject,prospectId,901,syntheticDocument]);
        api.callsCRM++;
        return [api.match?[{id:31}]:[]];
      }
      if(sql.includes('FROM carrito_invitado_acuses')||sql.includes('FROM carrito_recompra_acuses'))
        return [api.legacy?[{cliente_id:customerId,pedido_id:api.legacy}]:[]];
      api.writes.push(sql);
      assert.match(sql,/^(INSERT INTO|UPDATE) carrito_wa_borradores/);
      const [serie,titular,enlace,body]=sql.startsWith('INSERT')?args:[args[2],args[3],args[0],args[1]];
      api.draft={serie,titular,enlace,state:JSON.parse(body)};
      return [{}];
    }
  })};
  const unavailable=()=>{throw Error('No se permite el circuito local de ventas')};
  const modules={
    'node:crypto':require('node:crypto'),'node:util':require('node:util'),'next/server':require('next/server'),
    '@/data/mysql':{db},'@/app/api/auth/login/route':{POST:async()=>Response.json({cliente:{id:api.account}})},
    './auth':{verifyAuth:()=>({authenticated:false}),isAdmin:()=>false},
    './armMode':{armSeller:()=>901,accountReceipts:()=>true,conflictingLedger:async()=>false},
    './guestCatalog':{requireGuestLab:async()=>{},isGuestSku:sku=>/^PROTEC\d+$/.test(sku),activeList:unavailable},
    './guestSession':{accountEnabled:()=>true,cookie165:'sesion',sessionRef:req=>req.cookies.has('sesion')?Buffer.alloc(32,1):null,
      activeAccount:async()=>api.account?
      {id:api.account,account:api.auth,doc:syntheticDocument}:null,accountRow:async()=>api.account?{id:api.account}:null},
    './guestOrder':{reviewGuest:unavailable,confirmGuest:unavailable},
    './guestDifferences':{guestDifferences:unavailable,guestAdditional:unavailable},
    './guestPending':{requirePending(){},async pendingCheckout(cx,key,v,b){
      api.guests.push([v.draft?'whatsapp':'web',b.action]);
      return b.action==='guestConfirm'?{orderId:1510}:{};
    }},
    './stockFlow':{flowEnabled:()=>true,demandKey:()=>random(),
      async stockFlow(cx,key,v,b){api.stock.push(b.action);return {items:v.items}}},
    './guestStock':{acceptStock:async()=>{}},'./cartStore':{},
    './rate-limit':{getRateLimiter:()=>({check:()=>({allowed:true})})},
    './armOpportunity':{opportunityStatus:async()=>null},
    // En estos casos se comprueba la frontera de selección. El contrato de
    // transporte y el registro de intentos tienen ensayos independientes.
    './erpReplica1610':{
      async replicaStatus(input,policy){
        assert.equal(api.inTx,0);
        assert(policy.req.cookies.has('sesion'));
        assert.equal(input.link.ref,api.ref);
        return api.localStatus??{recoveryRequired:false};
      },
      async replicaAccount(input,policy){
        assert.equal(api.inTx,0);
        assert(policy.req.cookies.has('sesion'));
        assert.equal(input.channel,'whatsapp');
        assert.equal(input.customerId,customerId);
        assert.equal(input.cartId,api.draft.state.intent);
        assert.deepEqual(input.items,items);
        assert.deepEqual(input.link,{series,version:1,ref:api.ref});
        if(input.action==='confirm'){
          assert.equal(input.accepted,true);
          await api.before?.();
          await policy.beforeConfirm();
        }else assert.deepEqual(input.previousCents,finalItems.map(i=>i.unitCents));
        api.calls.push(input);
        if(input.action==='review')return {proof:random()+random(),expires:Date.now()+300000};
        return {orderId:1610,recovered:input.action==='recover'};
      }
    },
    './erpTransport168':{event1611:async input=>{
      assert.equal(api.inTx,0);
      assert.equal(input.session,Buffer.alloc(32,1).toString('hex'));
      assert.equal(input.ref,api.ref);
      if(input.action==='link')return {ok:true};
      if(input.action==='verify')return {code:'INVALID'};
      throw Error('Evento inesperado');
    },exchange168:async(input)=>{
      assert.equal(api.inTx,0,'El conector no debe retener una transacción local');
      assert.equal(input.customerId,customerId);assert.equal(input.channel,'whatsapp');
      assert(!input.items||input.items.every(x=>Object.keys(x).join(',')==='sku,cantidad'));
      api.calls.push(input);
      if(api.handler){
        const answer=await api.handler(input);
        if(answer)return answer;
      }
      if(api.orderId)return {...input,state:'recorded',orderId:api.orderId};
      if(input.action==='status')return {...input,state:'empty'};
      if(input.action==='confirm'){api.orderId=168;return {...input,state:'recorded',orderId:168,repeated:false}}
      assert.equal(input.action,'review');
      const lines=input.items.map(({sku,cantidad})=>{
        const item=finalItems.find(i=>i.sku===sku);
        const cents=api.prices?.[sku]??item.unitCents;
        return {sku,cantidad,title:item.title,description:'',model:'',brand:'',step:1,cents,subtotal:cents*cantidad};
      });
      return {...input,state:'quote',revision:'ensayo',currency:'USD',allowed:true,purchase:'repeat',lines,
        totalCents:lines.reduce((n,i)=>n+i.subtotal,0),expires:Date.now()+300000};
    }}
  };
  function load(name){
    if(modules[name])return modules[name];
    assert(['./waSelection','./waDraft','./waReplica1611','./erp168'].includes(name),name);
    const file=require.resolve('../src/lib/'+name+'.ts');
    if(!compiled.has(file)){
      const js=ts.transpileModule(readFileSync(file,'utf8'),{
        compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
      compiled.set(file,compileFunction(js.outputText,['require','exports','process'],{filename:file}));
    }
    compiled.get(file)(load,modules[name]={},{env});
    return modules[name];
  }
  const {customerSelection,armSelection}=load('./waSelection');
  async function call(arm,body,status){
    const text=JSON.stringify(body),stamp=String(Math.floor(Date.now()/1000));
    const headers=arm?{'x-cpf-time':stamp,'x-cpf-signature':createHmac('sha256',env.GUEST_ARM_SECRET)
      .update(stamp+'.'+text).digest('hex')}:{origin,cookie:api.cookie??'sesion=prueba'};
    const req=new NextRequest(origin+'/api/invitado/seleccion',{
      method:'POST',headers:{...headers,'content-type':'application/json'},body:text});
    const res=await (arm?armSelection:customerSelection)(req);
    const data=await res.json();
    assert.equal(res.status,status,JSON.stringify(data));
    if(res.cookies.has('__Secure-cpf-selection'))api.cookie=(api.cookie===''?'':'sesion=prueba; ')+res.headers.get('set-cookie').split(';')[0];
    if(res.cookies.has('__Secure-cpf-web-guest'))api.cookie=res.headers.get('set-cookie').split(';')[0];
    return data;
  }
  api.arm=(action,fields={},status=200)=>call(true,{...capture,action,...fields},status);
  const cartId=random();
  api.web=(action,fields={},status=200)=>call(false,{source:'web',action,cartId,items,...fields},status);
  api.shop=(action,fields={},status=200)=>call(false,{ref:api.ref,action,...fields},status);
  api.issue=async()=>{
    const ticket=await api.arm('issue',{accountId:customerId,items:finalItems});
    api.ref=ticket.url.split('#')[1];
  };
  api.prospect=()=>{
    const wa=load('./waDraft');
    api.ref=random()+random();
    api.draft={serie:series,titular:subject,enlace:wa.sha(api.ref),state:{arm:{prospectId},accountId:null,
      revision:1,version:1,items:finalItems,intent:random(),issued:random(),generation:1,
      signup:false,edited:false,expires:Date.now()+600000,until:Date.now()+900000}};
    api.ref=wa.reference(wa.mac(env.JWT_SECRET,'wa/v155',origin),api.draft);
    api.draft.enlace=wa.sha(api.ref);
  };
  return api;
}

test('Cuenta WhatsApp · 20 SKU, revisión y confirmación sólo en ERP, recuperación sin duplicar',async()=>{
  const t=lab();await t.issue();
  assert.equal((await t.shop('open')).items.length,20);
  const review=await t.shop('review',{version:1});
  assert.equal(review.totalCents,20500);assert.equal(review.lines.length,20);
  const send={version:1,proof:review.proof,expires:review.expires};
  assert.equal((await t.shop('confirm',send)).orderId,168);
  assert.equal((await t.shop('confirm',send)).orderId,168);
  assert.equal((await t.arm('status')).received,true);
  assert.equal((await t.shop('open')).orderId,168);
  assert.equal(t.calls.filter(x=>x.action==='confirm').length,1);
  assert.deepEqual(t.calls.find(x=>x.action==='confirm').items,items);
  assert.equal(new Set(t.calls.map(x=>x.operation)).size,1);
  assert(t.calls.every(x=>x.link.series===series&&x.link.version===1));
  assert(t.writes.every(x=>/^(INSERT INTO|UPDATE) carrito_wa_borradores/.test(x)));
});

test('El vínculo de prospecto requiere código, sesión y documento coincidente. El ERP recibe el origen',async()=>{
  const t=lab();t.prospect();
  await t.shop('useAccount',{version:1},403);
  const {code}=await t.arm('code');
  await t.shop('verify',{code});
  t.match=false;await t.shop('useAccount',{version:1},403);assert.equal(t.calls.length,0);
  t.match=true;
  assert.equal((await t.shop('useAccount',{version:1})).version,2);
  assert.equal(t.callsCRM,3);
  await t.shop('review',{version:2});
  assert.deepEqual(t.calls.at(-1).link,{series,version:2,prospectId});
  t.account=99;await t.shop('open',{},404);
  t.account=null;await t.shop('open',{},401);
  assert.equal(t.calls.length,3);
});

test('Una caída no habilita el circuito anterior ni altera el identificador de la selección',async()=>{
  const t=lab();await t.issue();
  const original=t.draft.state.intent;
  t.handler=async()=>{throw Error('sin respuesta')};
  assert.equal((await t.shop('open',{},503)).code,'ERP_UNAVAILABLE');
  await t.shop('save',{items,version:1},503);
  t.mode=false;
  assert.equal((await t.shop('review',{version:1},503)).code,'ERP_UNAVAILABLE');
  t.mode=true;t.handler=null;
  const updated=await t.shop('save',{items,version:1});
  assert.equal(updated.version,2);assert.equal(t.draft.state.intent,original);
  await t.shop('review',{version:1},409);
  await t.shop('review',{version:2});
  assert.equal(t.calls.at(-1).link.version,2);
  assert.deepEqual(t.calls.at(-1).items,items);
});

test('Envío en curso y respuesta perdida · impide editar, luego recupera el mismo acuse',async()=>{
  const t=lab();await t.issue();
  const {proof,expires}=await t.shop('review',{version:1});
  let start,finish;
  const started=new Promise(resolve=>{start=resolve});
  const done=new Promise(resolve=>{finish=resolve});
  t.handler=async input=>{
    if(input.action==='confirm'){
      start();await done;t.orderId=168;throw Error('respuesta perdida');
    }
  };
  const confirming=t.shop('confirm',{version:1,proof,expires},503);
  await started;
  assert.equal((await t.shop('save',{version:1,items},409)).code,'ERP_PENDING');
  assert.equal((await t.shop('open',{},409)).code,'ERP_PENDING');
  finish();
  assert.equal((await confirming).code,'ERP_PENDING');
  assert.equal((await t.shop('open')).orderId,168);
  assert.equal(t.calls.filter(x=>x.action==='confirm').length,1);
});

test('El enlace revocado durante la consulta de estado no puede confirmar',async()=>{
  const t=lab();await t.issue();
  t.handler=async({action})=>{if(action==='status')await t.arm('revoke')};
  assert.equal((await t.shop('confirm',{version:1,proof:'firma',expires:123},409)).code,'STALE');
  assert(!t.calls.some(c=>c.action==='confirm'));
  await t.shop('open',{},404);
});

test('Selección anterior con acuse local · no se vuelve a enviar al ERP',async()=>{
  const t=lab();await t.issue();delete t.draft.state.erp168;t.legacy=167;t.calls.length=0;
  assert.equal((await t.shop('open')).orderId,167);
  assert.equal((await t.shop('confirm',{version:1,proof:'firma',expires:123})).orderId,167);
  assert.equal(t.calls.length,0);
});

test('Aceptar un precio no acepta otros cambios. Confirmar exige cotización vigente del ERP',async()=>{
  const t=lab();await t.issue();
  const {expires,proof}=await t.shop('review',{version:1});
  t.prices={[items[0].sku]:310};
  assert.equal((await t.shop('confirm',{version:1,expires,proof},409)).code,'CHANGED');
  const offer=await t.shop('review',{version:1},409);
  assert.equal(offer.code,'DIFFERENCES');
  assert.deepEqual(offer.differences,[{sku:items[0].sku,kind:'price',unitCents:310}]);
  t.prices[items[1].sku]=320;
  const updated=await t.shop('save',{version:1,items:[{...items[0],unitCents:310},...items.slice(1)]});
  assert.equal(updated.items[0].unitCents,310);
  assert.equal(updated.items[1].unitCents,finalItems[1].unitCents);
  assert.deepEqual((await t.shop('review',{version:2},409)).differences,
    [{sku:items[1].sku,kind:'price',unitCents:320}]);
  assert(!t.calls.some(x=>x.action==='confirm'));
});

test('Inicio con contraseña · la referencia sola no es una sesión y se revalida la cuenta',async()=>{
  const t=lab();await t.issue();t.cookie='';
  await t.shop('open',{},401);
  const data=await t.shop('login',{cuil:syntheticDocument,password:random()});
  assert.equal(data.account,true);
  assert.equal((await t.shop('open')).items.length,20);
  const {proof,expires}=await t.shop('review',{version:1});
  t.account=null;
  await t.shop('confirm',{proof,expires,version:1},403);
  assert(!t.calls.some(x=>x.action==='confirm'));
});

test('Un nuevo presupuesto conserva la referencia y rechaza revisiones de la versión anterior',async()=>{
  const t=lab();await t.issue();
  const {proof,expires}=await t.shop('review',{version:1});
  const next=await t.arm('issue',{revision:2,accountId:customerId,items:finalItems});
  await t.shop('open',{},404);
  t.ref=next.url.split('#')[1];
  assert.equal((await t.shop('open')).version,2);
  assert.equal((await t.shop('confirm',{version:2,proof,expires},409)).code,'CHANGED');
  assert.equal(new Set(t.calls.map(x=>x.operation)).size,1);
  assert(!t.calls.some(x=>x.action==='confirm'));
});

test('Vuelve a verificar sesión, enlace y cerrojo tras recotizar, antes de confirmar con el ERP',async()=>{
  for(const revoke of ['session','link','lease']){
    const t=lab();await t.issue();
    const {proof,expires}=await t.shop('review',{version:1});
    t.handler=async input=>{
      if(input.action==='review'){
        if(revoke==='session')t.account=null;
        if(revoke==='link')await t.arm('revoke');
        if(revoke==='lease')t.draft.state.sendingUntil++;
      }
    };
    const result=await t.shop('confirm',{version:1,proof,expires},revoke==='session'?403:409);
    assert.equal(result.code,revoke==='session'?'ACCOUNT':'STALE');
    assert(!t.calls.some(c=>c.action==='confirm'));
  }
});

test('ERP_PENDING y timeout conservan 30 segundos de protección aunque el ERP devuelva vacío',async()=>{
  for(const pending of [true,false]){
    const t=lab();await t.issue();
    const {proof,expires}=await t.shop('review',{version:1});
    const ticket={version:1,proof,expires};
    t.handler=async input=>{
      if(input.action==='confirm'){
        if(pending)return {...input,state:'pending'};
        throw Error('timeout ambiguo');
      }
    };
    const started=Date.now();
    assert.equal((await t.shop('confirm',ticket,pending?409:503)).code,'ERP_PENDING');
    assert(t.draft.state.sendingUntil>=started+30000);
    for(const [action,payload] of [['open',{}],['save',{version:1,items}],['review',{version:1}],['confirm',ticket]])
      assert.equal((await t.shop(action,payload,409)).code,'ERP_PENDING');
    assert.equal(t.calls.filter(c=>c.action==='confirm').length,1);
    t.orderId=168;
    assert.equal((await t.shop('open')).orderId,168);
    assert.equal((await t.shop('confirm',ticket)).orderId,168);
    assert.equal(t.calls.filter(c=>c.action==='confirm').length,1);
  }
});

test('Réplica WA · emisión y apertura sin cotizar, aceptación explícita y copia inmutable',async()=>{
  const t=lab();t.replica=true;await t.issue();
  const ref=t.ref;
  await t.issue();
  assert.equal(t.ref,ref);
  assert.equal(t.draft.state.replica1610,true);
  assert.equal((await t.shop('open')).items.length,20);
  assert.equal((await t.arm('status',{},409)).code,'ERP_PENDING');
  assert.equal(t.calls.length,0);
  const {proof,expires}=await t.shop('review',{version:1});
  const send={version:1,proof,expires};
  await t.shop('confirm',send,400);
  await t.shop('confirm',{...send,accepted:false},400);
  await t.shop('confirm',{...send,accepted:true,customerId},400);
  await t.shop('review',{version:1,items},400);
  await t.shop('save',{version:1,items},409);
  await t.arm('issue',{revision:2,accountId:customerId,items:finalItems},409);
  await t.arm('renew',{generation:1},409);
  await t.shop('confirm',{...send,accepted:true,version:2},409);
  assert.equal((await t.shop('confirm',{...send,accepted:true})).orderId,1610);
  assert.deepEqual(t.calls.map(c=>c.action),['review','confirm']);
  assert.equal(t.calls[1].proof,proof);assert.equal(t.calls[1].expires,expires);
  assert.equal(t.writes.length,1);
});

test('Réplica WA · al volver sólo muestra el bloqueo, recupera expresamente la misma selección',async()=>{
  const t=lab();t.replica=true;await t.issue();
  t.localStatus={recoveryRequired:true};
  assert.equal((await t.shop('open')).recoveryRequired,true);
  await t.shop('recover',{version:1,items},400);
  await t.shop('recover',{version:2},409);
  assert.equal(t.calls.length,0);
  assert.deepEqual(await t.shop('recover',{version:1}),{orderId:1610,recovered:true});
  t.localStatus={orderId:1610,recoveryRequired:false};
  assert.equal((await t.shop('open')).orderId,1610);
  assert.deepEqual(t.calls.map(c=>c.action),['recover']);
});

test('Réplica WA · el código local no habilita cuentas ni sustituye la sesión revocable',async()=>{
  const t=lab();t.replica=true;await t.issue();t.cookie='';
  await t.shop('open',{},401);
  await t.shop('login',{cuil:syntheticDocument,password:random()},401);
  t.cookie='sesion=prueba';t.account=99;
  await t.shop('review',{version:1},404);
  t.account=customerId;t.prospect();
  const {code}=await t.arm('code');
  await t.shop('verify',{code},401); // El ERP rechaza el código de invitado.
  t.cookie='';
  await t.shop('verify',{code});
  t.cookie='sesion=prueba; '+t.cookie;
  await t.shop('useAccount',{version:1},403);
  assert.equal(t.draft.state.accountId,null);
  assert.equal(t.calls.length,0);
});

test('Réplica WA · rechaza referencias y artículos que ya no corresponden a la emisión',async()=>{
  const t=lab();t.replica=true;await t.issue();
  t.draft.state.items[0].cantidad++;
  assert.equal((await t.shop('review',{version:1},409)).code,'CHECK');
  t.draft.state.items[0].cantidad--;
  t.draft.titular=random();
  assert.equal((await t.shop('review',{version:1},404)).code,'GONE');
  assert.equal(t.calls.length,0);
});

test('Réplica WA · conserva la autoridad al cambiar de modo y veta revocaciones durante el cierre',async()=>{
  for(const change of ['sesion','enlace']){
    const t=lab();t.replica=true;await t.issue();
    t.replica=false;
    await t.shop('open',{},409);
    await t.arm('issue',{accountId:customerId,items:finalItems},409);
    t.replica=true;
    const ticket=await t.shop('review',{version:1});
    t.before=async()=>{if(change==='enlace')await t.arm('revoke');else t.auth++};
    await t.shop('confirm',{...ticket,version:1,accepted:true},change==='sesion'?403:409);
    assert.deepEqual(t.calls.map(c=>c.action),['review']);
  }
  const old=lab();await old.issue();old.replica=true;
  await old.shop('open',{},409);
  delete old.draft.state.erp168;
  await old.shop('review',{version:1},409);
});

for(const [name,bridge,replica] of [['puente 167',true,false],['réplica 1610',false,true],['ambos',true,true]]){
  test('Alta web con '+name+' · bloqueo de pedidos locales aun con sesión anterior, stock y WhatsApp disponibles',async()=>{
    const t=lab();t.cookie='';
    const profile={business:'Ensayo'},confirmation={profile,proof:random()+random(),expires:Date.now()+60000,accepted:true};
    // Una pestaña tenía una sesión y solicitó revisar antes de activar el ERP.
    await t.web('guestReview',{profile});
    assert.match(t.cookie,/^__Secure-cpf-web-guest=/);
    t.bridge=bridge;t.replica=replica;
    for(const [action,body] of [['guestReview',{profile}],['guestConfirm',confirmation],['guestStatus',{}]]){
      assert.equal((await t.web(action,body,404)).code,'OFF');
    }
    assert.deepEqual(t.guests,[['web','guestReview']]);
    await t.web('stockReview');
    await t.web('stockApply',{proof:random()+random(),expires:confirmation.expires,quantities:[],extra:''});
    assert.deepEqual(t.stock,['stockReview','stockApply']);
    assert.equal(t.writes.length,0);
    t.cookie='';t.prospect();
    const {code}=await t.arm('code');
    await t.shop('verify',{code});
    await t.shop('guestReview',{version:1,profile});
    assert.equal((await t.shop('guestConfirm',{version:1,...confirmation})).orderId,1510);
    assert.deepEqual(t.guests,[['web','guestReview'],['whatsapp','guestReview'],['whatsapp','guestConfirm']]);
  });
}
