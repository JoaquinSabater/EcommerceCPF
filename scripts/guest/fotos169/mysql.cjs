'use strict';
// Sólo MySQL local de mysql/aislado.py. Las cuentas y los artículos son ficticios.
const assert=require('node:assert/strict');
const {readFileSync,mkdtempSync,unlinkSync,rmdirSync}=require('node:fs');
const {join}=require('node:path');
const {randomBytes}=require('node:crypto');
const {gestionar}=require('./operador.cjs');
const origin='https://panel.invalid';
const cookie='__Host-cpf-fotos169';
// Ambos editores usan las rutas de la tienda y el mismo MySQL temporal.
// Simular la identidad administrativa y el proveedor de imágenes sin red.
function editors(load,session,sample){
  const ts=require('typescript'),{compileFunction}=require('node:vm');
  const {guestImages}=load('@/lib/guestImages');
  const env={ADMIN_PHOTOS_V167:'1',NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1',
    CLOUDINARY_CLOUD_NAME:new URL(sample).pathname.split('/')[1],
    CLOUDINARY_API_KEY:'ensayo',CLOUDINARY_API_SECRET:'ensayo'};
  const uploads=[];
  let duringUpload;
  const fake={
    '@/lib/auth':{requireAdmin:()=>({user:{id:91,authenticatedByPassword:true}})},
    '@/lib/rate-limit':{RateLimitConfigs:{upload:{}},getRateLimiter:()=>({check:()=>({allowed:true})})},
    cloudinary:{v2:{uploader:{upload_stream({public_id},done){
      return {end(){
        uploads.push(public_id);
        const pause=duringUpload;
        duringUpload=undefined;
        Promise.resolve().then(pause).then(()=>done(null,{public_id,resource_type:'image',format:'png',
          width:1,height:1,secure_url:guestImages({item_id:2,cover:public_id}).image}),done);
      }};
    }}}}
  };
  function local(name){
    const filename=require.resolve('../../../src/'+name+'.ts'),out={};
    const {outputText}=ts.transpileModule(readFileSync(filename,'utf8'),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
    compileFunction(outputText,['exports','require','process'],{filename})(out,
      dep=>Object.hasOwn(fake,dep)?fake[dep]:load(dep),{env});
    return out;
  }
  fake['@/lib/photoHandler169']=local('lib/photoHandler169');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  function panel(path,staff){
    const route=local('app/api/'+path+'/route');
    function send(body){
      const method=body?'POST':'GET';
      const req=new Request(origin+'/api/'+path+'?id=2',{method,headers:{origin,'sec-fetch-site':'same-origin'},body});
      req.cookies=new Map(staff?[[cookie,{value:session}]]:[]);
      return route[method](req);
    }
    return {async read(){const result=await send();assert.equal(result.status,200);return result.json()},
      write(version,slot){
        const form=new FormData();
        form.set('file',new Blob([png],{type:'image/png'}),'prueba.png');
        form.set('version',version);form.set('slot',slot);
        return send(form);
      }};
  }
  return {admin:panel('admin/items/fotos',false),staff:panel('fotos/imagen',true),uploads,
    pauseFor:operation=>{duringUpload=operation}};
}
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
  // El proveedor se simula en memoria. La galería y ambos editores usan la cuenta de ensayo.
  Object.assign(process.env,{GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',
    CLOUDINARY_CLOUD_NAME:'fotos-lab',NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:'fotos-lab'});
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
    const events=()=>sql('SELECT operador_id,item_id,posicion FROM fotos_eventos_169 ORDER BY id');
    assert.deepEqual(await events(),[{operador_id:current.actor,item_id:2,posicion:'photo2'}]);
    assert.deepEqual(before,await sql('SELECT * FROM articulos ORDER BY codigo_interno'));
    console.log('PASS · Búsqueda mínima por ID y nombre. Foto y auditoría en una transacción, artículos intactos.');
    const {admin,staff,uploads,pauseFor}=editors(load,first,saved.photos.photo2);
    const details=async()=>(await sql('SELECT * FROM item_detalle WHERE item_id=2'))[0];
    const prior=await details(),initialEvents=await events();
    assert.deepEqual(await admin.read(),saved);
    assert.deepEqual(await staff.read(),saved);
    // Administración cambia la portada mientras el operador sube la tercera foto.
    // La segunda comprobación dentro de la transacción debe detectar el cambio.
    let changed;
    pauseFor(async()=>{changed=await admin.write(saved.version,'cover')});
    const conflict=await staff.write(saved.version,'photo3');
    assert.equal(changed.status,200);assert.equal(conflict.status,409);
    const afterAdmin=await changed.json();
    assert.notEqual(afterAdmin.version,saved.version);
    assert.deepEqual(await staff.read(),afterAdmin);
    assert.deepEqual(await details(),{...prior,foto_portada:uploads[1]});
    assert.deepEqual(await events(),initialEvents);
    // El operador elige nuevamente el archivo sobre la versión actual.
    const accepted=await staff.write(afterAdmin.version,'photo3');
    assert.equal(accepted.status,200);
    const shared=await accepted.json();
    assert.notEqual(shared.version,afterAdmin.version);
    assert.equal((await admin.write(afterAdmin.version,'cover')).status,409);
    assert.equal(uploads.length,3);
    assert.deepEqual(await admin.read(),shared);assert.deepEqual(await staff.read(),shared);
    assert.deepEqual(await details(),{...prior,foto_portada:uploads[1],foto3_url:uploads[2]});
    const history=[...initialEvents,{operador_id:current.actor,item_id:2,posicion:'photo3'}];
    assert.deepEqual(await events(),history);
    assert.deepEqual(await sql('SELECT * FROM articulos ORDER BY codigo_interno'),before);
    console.log('PASS · Administración y Fotos ven la misma ficha. Conflicto 409 en ambas direcciones, relectura y una sola auditoría por cambio del operador.');
    // Una escritura ajena al carrito simula el editor del ERP sobre la misma fila.
    // Las lecturas del catálogo conservan su caché entre cambios de la galería.
    await pool.query('CREATE TABLE item_fichas (item_id INT PRIMARY KEY, actual JSON)');
    const {readSheets}=load('@/lib/guestSheets'),{guestImages}=load('@/lib/guestImages');
    const catalog=async()=>(await readSheets(pool,[2],guestImages)).entries.get(2);
    const initial=await catalog();
    const erpGallery=[1,2,3,4].map(n=>'productos/2/galeria/ensayo_'+n);
    const expected={...await details(),foto_portada:'foto4_url',foto1_url:erpGallery[0],
      foto2_url:erpGallery[1],foto3_url:erpGallery[2],foto4_url:erpGallery[3]};
    pauseFor(()=>sql('UPDATE item_detalle SET foto_portada=?,foto1_url=?,foto2_url=?,foto3_url=?,foto4_url=? WHERE item_id=2',
      [expected.foto_portada,...erpGallery]));
    assert.equal((await staff.write(shared.version,'photo4')).status,409);
    assert.deepEqual(await events(),history);
    assert.deepEqual(await details(),expected);
    const fromErp=await staff.read(),updated=await catalog();
    assert.notEqual(fromErp.version,shared.version);
    assert.notEqual(updated.stamp,initial.stamp);
    assert.equal(fromErp.photos.cover,fromErp.photos.photo4);
    assert.deepEqual(updated.images,[fromErp.photos.cover,fromErp.photos.photo,fromErp.photos.photo2,fromErp.photos.photo3]);
    const replay=await Promise.all([staff.write(fromErp.version,'photo4'),staff.write(fromErp.version,'photo4')]);
    assert.deepEqual(replay.map(r=>r.status).sort(),[200,409]);
    const fresh=await replay.find(r=>r.ok).json(),after=await catalog();
    assert.deepEqual(await admin.read(),fresh);
    assert.equal(fresh.photos.cover,fresh.photos.photo4);
    assert.notEqual(fresh.photos.cover,fromErp.photos.cover);
    assert.equal(after.images[0],fresh.photos.cover);
    assert.equal(new URL(after.images[0]).pathname.split('/')[1],'fotos-lab');
    const {guestRows,project}=load('@/lib/guestCatalog');
    const rows=await sql(guestRows+' AND i.id=?',['',2]);
    assert(rows.length>0);
    for(const row of rows)assert.equal(project(row,false).image,after.image);
    assert.equal(after.images.length,4);
    assert.equal(after.commercial,initial.commercial);
    const changedRow=await details();
    assert.notEqual(changedRow.foto4_url,expected.foto4_url);
    assert.deepEqual(changedRow,{...expected,foto4_url:changedRow.foto4_url});
    assert.deepEqual(await sql('SELECT * FROM articulos ORDER BY codigo_interno'),before);
    history.push({operador_id:current.actor,item_id:2,posicion:'photo4'});
    assert.deepEqual(await events(),history);
    console.log('PASS · Edición ERP simulada de cinco posiciones. Portada referenciada actualizada en catálogo. Dos reintentos concurrentes dan un guardado y un único evento.');
    const next=await credentials(await ask(signIn));
    assert.equal(await check(first),false);
    await assert.rejects(savePhoto(pool,2,fresh.version,'photo4','productos/2/galeria/img_'+'b'.repeat(32),identity),{code:'FORBIDDEN'});
    assert.deepEqual(await events(),history);
    assert.deepEqual(await readPhotos(pool,2),fresh);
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
    assert.deepEqual(await events(),history);
    assert.equal((await state()).estado,'baja');
    console.log('PASS · Rotación de sesión, cierre, bloqueo temporal, caducidad, reinicio y baja efectiva sin perder historial.');
  }finally{
    try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}
    rmdirSync(temp);
  }
};
