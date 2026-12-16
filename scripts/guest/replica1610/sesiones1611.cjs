'use strict';
// Ruta real de cuenta, cookies de Next y MySQL de laboratorio. Sólo se sustituye el proceso del ERP.
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {compileFunction}=require('node:vm');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const ts=require('typescript'),bcrypt=require('bcryptjs'),next=require('next/server');
const origin='https://tienda.invalid';
const source=name=>readFileSync(path.resolve(__dirname,name),'utf8');
const random=()=>randomBytes(32).toString('hex');
module.exports=async(pool,load)=>{
  const sql=async(q,args=[])=> (await pool.execute(q,args))[0];
  await load('@/lib/guestCatalog').requireGuestLab(pool);
  const schema=source('../account165/sesion.sql').replace(/^--.*$/gm,'').trim();
  assert.match(schema,/^CREATE TABLE carrito_sesion_165 [^;]+;$/);
  await pool.query(schema);
  await pool.query('ALTER TABLE clientes ADD cuit_dni VARCHAR(16)');
  await pool.query('ALTER TABLE clientes_auth ADD password_hash VARCHAR(90)');
  const users=[37,38].map(id=>({id,cuit:'000000'+id,password:random()}));
  for(const u of users){
    await sql('UPDATE clientes SET cuit_dni=? WHERE id=?',[u.cuit,u.id]);
    await sql('UPDATE clientes_auth SET password_hash=? WHERE cliente_id=?',[await bcrypt.hash(u.password,5),u.id]);
  }
  Object.assign(process.env,{GUEST_ERP_V168:'1',NEXT_PUBLIC_GUEST_ERP_V168:'1',GUEST_ACCOUNT_V165:'1',
    NEXT_PUBLIC_GUEST_ACCOUNT_V165:'1',GUEST_CART_ENABLED:'1',NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ORIGIN:origin,
    GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',JWT_SECRET:random()});
  const modules={'node:crypto':require('node:crypto'),'next/server':next,bcryptjs:bcrypt,
    '@/data/mysql':{db:pool},'jsonwebtoken':require('jsonwebtoken')};
  const bound=new Map(), events=[];
  let failure;
  const sessionRow=async ref=>(await sql('SELECT cliente_id,vence FROM carrito_sesion_165 WHERE huella=UNHEX(?)',[ref]))[0];
  const count=async()=>(await sql('SELECT COUNT(*) n FROM carrito_sesion_165'))[0].n;
  modules['./erpTransport168']={event1611:async data=>{
    assert.deepEqual(Object.keys(data).sort(),['action','session']);
    const {action,session}=data;
    assert.match(session,/^[a-f0-9]{64}$/);
    const row=await sessionRow(session);
    if(action==='login'){
      assert(row&&row.vence>Date.now(),'El alta requiere una fila confirmada');
      bound.set(session,row.cliente_id);
    }else{
      assert.equal(action,'logout');
      assert(!row,'La baja local debe resultar visible antes de notificar al ERP');
      bound.delete(session);
    }
    events.push(action);
    if(failure===action)throw Error('CORTE');
    if(failure==='malformed'&&action==='login')return {ok:true,unexpected:true};
    return {ok:true};
  }};
  modules['@/lib/erpReplica1610']={replicaSession:async(req,id)=>
    bound.get(modules['./guestSession'].sessionRef(req)?.toString('hex'))===id};
  for(const name of ['guestCatalog','armMode','waDraft','rate-limit','erp168'])
    modules['./'+name]=modules['@/lib/'+name]=load('@/lib/'+name);
  function compile(file){
    const out={},js=ts.transpileModule(source('../../../src/'+file+'.ts'),{compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}});
    compileFunction(js.outputText,['require','exports'])(k=>{assert(Object.hasOwn(modules,k),k);return modules[k]},out);
    return out;
  }
  modules['./auth']=compile('lib/auth');
  const session=modules['./guestSession']=modules['@/lib/guestSession']=compile('lib/guestSession');
  const {POST}=compile('app/api/invitado/cuenta/route');
  const pathName='/api/invitado',cookie=session.cookie165;
  const call=async(action,token,user,status=200,signedIn=false)=>{
    const headers={origin,'sec-fetch-site':'same-origin','content-type':'application/json'};
    if(token)headers.cookie=cookie+'='+token;
    const req=new next.NextRequest(origin+pathName+'/cuenta',{method:'POST',headers,body:JSON.stringify(user
      ?{action,cuit:user.cuit,password:user.password}:{action})});
    const res=await POST(req);
    assert.equal(res.status,status,action+' · respuesta inesperada');
    assert.deepEqual(await res.json(),{signedIn});
    const issued=res.cookies.get(cookie);
    if(action==='login'&&signedIn){
      assert(issued?.secure&&issued.httpOnly&&issued.sameSite==='strict'&&issued.path===pathName);
      assert.equal(issued.maxAge,session.age165);
      return issued.value;
    }
    if(action==='logout')assert.equal(issued?.maxAge,0);
    else assert(!issued);
  };
  const login=(user,token)=>call('login',token,user,200,true);
  const limiter=modules['./rate-limit'].getRateLimiter();
  try{
    const [first,second]=users;
    await call('login',null,{...first,password:random()},401);
    assert.deepEqual(events,[]);
    const a=await login(first);
    const ref=key=>session.digest(key).toString('hex');
    assert.equal(bound.get(ref(a)),first.id);
    await call('status',a,null,200,true);
    const b=await login(second,a);
    assert.deepEqual(events,['login','logout','login']);
    assert(!bound.has(ref(a))&&bound.get(ref(b))===second.id);
    await call('status',a);
    await call('status',b,null,200,true);
    await sql('UPDATE carrito_sesion_165 SET vence=? WHERE huella=UNHEX(?)',[Date.now()-1,ref(b)]);
    await call('status',b);
    assert.equal(bound.size,0);
    assert.equal(await count(),0);
    console.log('PASS · Alta después del COMMIT, cookie segura, cambio de cuenta, vínculo anterior y vencimiento.');
    const c=await login(first);
    await call('logout',c);
    await call('logout',c);
    assert.deepEqual(events.splice(-2),['login','logout']);
    assert.equal(bound.size,0);
    assert.equal(await count(),0);
    limiter.cleanup();
    const silent=await login(second);
    await sql('UPDATE carrito_sesion_165 SET vence=? WHERE huella=UNHEX(?)',[Date.now()-1,ref(silent)]);
    const next=await login(first);
    assert(!bound.has(ref(silent))&&bound.get(ref(next))===first.id);
    await call('logout',next);
    assert.equal(await count(),0);
    console.log('PASS · Vencimiento sin nueva consulta del titular, revocación tras guardar la siguiente sesión.');
    limiter.cleanup();
    for(failure of ['login','malformed']){
      await call('login',null,first,503);
      assert.deepEqual(events.splice(-2),['login','logout']);
      assert.equal(bound.size,0);
      assert.equal(await count(),0);
    }
    failure='logout';
    const d=await login(first);
    await call('login',d,second,503);
    assert.equal(await count(),0);
    const e=await login(first);
    await call('logout',e,null,503);
    assert.equal(await count(),0);
    console.log('PASS · Baja idempotente, corte o acuse inválido al vincular, y pérdida del acuse al rotar o salir.');
    limiter.cleanup();
    process.env.GUEST_REPLICA_V1610=process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610='0';
    events.length=0;
    const classic=await login(second);
    await call('status',classic,null,200,true);
    await call('logout',classic);
    assert.deepEqual(events,[]);
    console.log('PASS · Sesión de tienda sin eventos con réplica desactivada.');
  }finally{limiter.cleanup()}
};
