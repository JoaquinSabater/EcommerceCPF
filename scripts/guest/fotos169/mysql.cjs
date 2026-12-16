'use strict';
// Sólo MySQL local de mysql/aislado.py. Las cuentas y los artículos son ficticios.
const assert=require('node:assert/strict');
const {readFileSync,mkdtempSync,unlinkSync,rmdirSync}=require('node:fs');
const {join}=require('node:path');
const {randomBytes}=require('node:crypto');
const {gestionar}=require('./operador.cjs');
const origin='https://panel.invalid';
const cookie='__Host-cpf-fotos169';
function request(path,body,session,extra={}){
  const req=new Request(origin+'/api/fotos/'+path,{
    method:body?'POST':'GET',headers:{origin,'content-type':'application/json','sec-fetch-site':'same-origin',...extra},
    body:body?JSON.stringify(body):undefined
  });
  req.cookies=new Map(session?[[cookie,{value:session}]]:[]);
  return req;
}
module.exports=async(pool,load)=>{
  const sql=async(stmt,args=[])=>(await pool.execute(stmt,args))[0];
  const [server]=await sql('SELECT DATABASE() AS base, @@global.skip_networking AS offline');
  assert.match(server.base,/^prueba_[0-9a-f]{16}$/);
  assert.equal(Number(server.offline),1);
  for(const ddl of readFileSync(join(__dirname,'estructura.sql'),'utf8').replace(/^--.*$/gm,'').split(';').map(x=>x.trim()).filter(Boolean)){
    assert.match(ddl,/^CREATE TABLE fotos_/);
    await pool.query(ddl);
  }
  await pool.query('ALTER TABLE item_detalle ADD foto2_url VARCHAR(255), ADD foto3_url VARCHAR(255), ADD foto4_url VARCHAR(255)');
  const {photoStatus,photoSignIn,photoAccess,lockPhotoSession,photoItems}=load('@/lib/photoStaff169');
  const {readPhotos,savePhoto}=load('@/lib/adminPhotos167');
  const ask=(body,session,headers)=>photoSignIn(request('sesion',body,session,headers));
  const item=(s,q)=>photoItems(request('items?q='+encodeURIComponent(q),null,s));
  const check=async s=>(await (await photoStatus(request('sesion',null,s))).json()).active;
  const credentials=async r=>{
    assert.equal(r.status,200);
    const header=r.headers.get('set-cookie');
    assert(['Secure','HttpOnly','Path=/','SameSite=Strict','Max-Age=1800'].every(k=>header.includes(k)));
    assert.deepEqual(await r.json(),{active:true});
    const v=header.split(';')[0].split('=')[1];
    assert(v.length===64);
    return v;
  };
  assert.equal((await photoStatus(request('sesion'))).status,404);
  Object.assign(process.env,{PHOTOS_STAFF_V169:'1',NEXT_PUBLIC_PHOTOS_STAFF_V169:'1',ADMIN_PHOTOS_V167:'1',
    NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1',PHOTOS_STAFF_ORIGIN:origin});
  const login='operador.demo',password=randomBytes(24).toString('hex'),signIn={action:'login',login,password};
  const temp=mkdtempSync('/tmp/fotos-ensayo-');
  const file=join(temp,'activacion');
  const issue=async action=>{
    const created=await gestionar(pool,action,login,file);
    assert.equal(created.estado,'pendiente');
    const code=readFileSync(file,'ascii');
    unlinkSync(file);
    return {action:'activate',login,password,code};
  };
  try{
    const activation=await issue('alta');
    const state=()=>gestionar(pool,'estado',login);
    assert.equal((await state()).estado,'pendiente');
    await assert.rejects(gestionar(pool,'alta',login,file),{code:'EXISTS'});
    assert.equal((await item(null,'Funda')).status,401);
    assert.equal((await ask(signIn)).status,403);
    assert.equal((await ask({...activation,role:'admin'})).status,403);
    assert.equal((await ask(activation,null,{origin:'https://otro.invalid'})).status,403);
    const sessions=await Promise.all([ask(activation),ask(activation)]);
    assert.deepEqual(sessions.map(s=>s.status).sort(),[200,403]);
    const first=await credentials(sessions.find(s=>s.ok));
    assert(await check(first));
    assert.equal((await state()).estado,'activo');
    assert.equal((await ask(activation)).status,403);
    const mixed=request('sesion',null,first);
    mixed.cookies.set('auth_token',{value:'simulada'});
    assert.equal((await photoAccess(mixed)).status,403);
    console.log('PASS · Activación individual en MySQL con un único uso concurrente. Sin permisos mezclados.');
    const list=await(await item(first,'FuNdA')).json();
    assert(list.items.length>1&&list.items.every(row=>Object.keys(row).sort().join(',')==='id,nombre'));
    assert.deepEqual(await(await item(first,'#2')).json(),{items:[{id:2,nombre:'Funda de silicona'}],more:false});
    assert.equal((await item(first,'#0')).status,400);
    const current=await photoAccess(request('imagen?id=2',null,first));
    assert.equal(current.actor,(await state()).id);
    const identity={actor:current.actor,lock:cx=>lockPhotoSession(cx,current)};
    const before=await sql('SELECT * FROM articulos ORDER BY codigo_interno');
    const snapshot=await readPhotos(pool,2);
    const saved=await savePhoto(pool,2,snapshot.version,'photo2','productos/2/galeria/img_'+'a'.repeat(32),identity);
    assert(saved.photos.photo2);
    const events=()=>sql('SELECT operador_id,item_id,posicion FROM fotos_eventos_169');
    assert.deepEqual(await events(),[{operador_id:current.actor,item_id:2,posicion:'photo2'}]);
    assert.deepEqual(before,await sql('SELECT * FROM articulos ORDER BY codigo_interno'));
    console.log('PASS · Búsqueda mínima por ID y nombre. Foto y auditoría en una transacción, artículos intactos.');
    const next=await credentials(await ask(signIn));
    assert.equal(await check(first),false);
    await assert.rejects(savePhoto(pool,2,saved.version,'photo3','productos/2/galeria/img_'+'b'.repeat(32),identity),{code:'FORBIDDEN'});
    assert.equal((await events()).length,1);
    assert.equal((await readPhotos(pool,2)).version,saved.version);
    assert.equal((await ask({action:'logout'},next)).status,200);
    assert.equal(await check(next),false);
    for(let n=0;n<5;n++)assert.equal((await ask({...signIn,password:randomBytes(12).toString('hex')})).status,403);
    assert.equal((await ask(signIn)).status,403);
    const again=await issue('reiniciar');
    assert.equal((await ask(signIn)).status,403);
    await sql('UPDATE fotos_operadores_169 SET alta_vence=0 WHERE usuario=?',[login]);
    assert.equal((await ask(again)).status,403);
    const renewed=await credentials(await ask(await issue('reiniciar')));
    await sql('UPDATE fotos_sesiones_169 SET vence=0 WHERE operador_id=?',[current.actor]);
    assert.equal(await check(renewed),false);
    const last=await credentials(await ask(signIn));
    await gestionar(pool,'baja',login);
    assert.equal(await check(last),false);
    assert.equal((await item(last,'#2')).status,401);
    assert.equal((await ask(signIn)).status,403);
    assert.equal((await events()).length,1);
    assert.equal((await state()).estado,'baja');
    console.log('PASS · Rotación de sesión, cierre, bloqueo temporal, caducidad, reinicio y baja efectiva sin perder historial.');
  }finally{
    try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}
    rmdirSync(temp);
  }
};
