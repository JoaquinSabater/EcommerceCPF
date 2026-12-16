'use strict';
// Rutas y persistencia de fotos del operador. Simular sesión, MySQL y archivos en memoria.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compileFunction}=require('node:vm');
const {readFileSync}=require('node:fs');
const crypto=require('node:crypto');
const ts=require('typescript');

const origin='https://tienda.invalid',endpoint=origin+'/api/fotos/imagen?id=37';
const slots={cover:'foto_portada',photo:'foto1_url',photo2:'foto2_url',photo3:'foto3_url',photo4:'foto4_url'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const file=new Blob([png],{type:'image/png'});
const cache=new Map();
function compile(name){
  if(cache.has(name))return cache.get(name);
  const filename=require.resolve('../src/'+name+'.ts');
  const {outputText}=ts.transpileModule(readFileSync(filename,'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  });
  const run=compileFunction(outputText,['exports','require','process'],{filename});
  cache.set(name,run);
  return run;
}
function lab(opt={}){
  const calls=[],events=[];
  const who={actor:12,origin,sessionHash:crypto.randomBytes(32).toString('hex')};
  const row={detail:37,cover:null,photo:null,photo2:null,photo3:null,photo4:null};
  let draft=null,event;
  const cx={
    async beginTransaction(){calls.push('begin');draft={...row}},
    async execute(sql,args){
      assert(draft);
      if(sql==='SELECT id FROM items WHERE id=? FOR UPDATE'){
        assert.deepEqual(args,[37]);return [[{id:37}]];
      }
      if(sql.startsWith('SELECT d.item_id AS detail')){
        assert(sql.endsWith('FOR UPDATE'));assert.deepEqual(args,[37]);return [[{...draft}]];
      }
      if(sql.startsWith('UPDATE item_detalle SET ')){
        const slot=Object.keys(slots).find(k=>sql==='UPDATE item_detalle SET '+slots[k]+'=? WHERE item_id=?');
        assert(slot);assert.equal(args[1],37);
        calls.push('write');draft[slot]=args[0];return [{affectedRows:1}];
      }
      assert.equal(sql,'INSERT INTO fotos_eventos_169 (operador_id,item_id,posicion) VALUES (?,?,?)');
      calls.push('event');event=args;
      return [{affectedRows:opt.failLog?0:1}];
    },
    async commit(){calls.push('commit');Object.assign(row,draft);events.push(event);draft=null},
    async rollback(){calls.push('rollback');draft=null},
    release(){calls.push('release')}
  };
  const db={
    async getConnection(){return cx},
    async execute(sql,args){
      assert(sql.startsWith('SELECT d.item_id AS detail'));assert.deepEqual(args,[37]);calls.push('read');
      return [[{...row}]];
    }
  };
  const modules={
    'node:crypto':crypto,'server-only':{},'@/data/mysql':{db},
    '@/lib/photoStaff169':{
      async photoAccess(){return opt.denied?new Response(null,{status:opt.denied}):who},
      async lockPhotoSession(tx,session){
        assert.equal(tx,cx);assert.equal(session,who);
        calls.push('lock');
        if(opt.revoked)throw Object.assign(Error(),{code:'FORBIDDEN'});
      }
    },
    '@/lib/rate-limit':{getRateLimiter:()=>({check:k=>{
      assert.equal(k,'staff-photo:12');return {allowed:!opt.quota};
    }}),RateLimitConfigs:{upload:{}}},
    cloudinary:{v2:{uploader:{upload_stream(params,cb){
      return {end(bytes){
        calls.push('upload');assert.deepEqual(bytes,png);assert.equal(params.overwrite,false);
        const id=params.public_id;
        cb(null,{public_id:id,secure_url:'https://res.cloudinary.com/'+params.cloud_name+'/image/upload/v1/'+id+'.png',
          resource_type:'image',format:'png',width:1,height:1});
      }};
    }}}}
  };
  const env={NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1',ADMIN_PHOTOS_V167:opt.off?'0':'1',
    CLOUDINARY_API_KEY:'ensayo',CLOUDINARY_API_SECRET:'ensayo'};
  const load=name=>{
    const out={};
    compile(name)(out,id=>{assert(Object.hasOwn(modules,id),id);return modules[id]},{env});
    return out;
  };
  const images=load('lib/guestImages');
  modules['./guestImages']=modules['@/lib/guestImages']=images;
  const sample=images.guestImages({item_id:37,cover:'productos/37/portada/foto'}).image;
  env.CLOUDINARY_CLOUD_NAME=new URL(sample).pathname.split('/')[1];
  if(opt.mismatch)Object.assign(env,{GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',
    CLOUDINARY_CLOUD_NAME:'fotos-lab',NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:'otro-lab'});
  modules['@/lib/adminPhotos167']=load('lib/adminPhotos167');
  modules['@/lib/photoHandler169']=load('lib/photoHandler169');
  const route=load('app/api/fotos/imagen/route');
  return {calls,events,row,
    get:(url=endpoint)=>route.GET(new Request(url)),
    save:(data={},headers={origin})=>{
      const body=new FormData();
      for(const [key,val] of Object.entries({file,slot:'cover',version:'a'.repeat(64),...data}))body.append(key,val);
      return route.POST(new Request(endpoint,{method:'POST',headers,body}));
    }};
}

test('Fotos de operador · sesión, permiso, opciones y almacenamiento se verifican antes de leer o escribir',async()=>{
  for(const [opt,expected] of [[{off:true},404],[{denied:401},401],[{denied:403},403],[{mismatch:true},503]]){
    const b=lab(opt);
    assert.equal((await b.get()).status,expected);
    assert.equal((await b.save()).status,expected);
    assert.deepEqual(b.calls,[]);
  }
});
test('Fotos de operador · un ítem por consulta, sin precio, stock, datos comerciales ni sesión en la respuesta',async()=>{
  const b=lab();
  for(const url of [endpoint+'&id=38',endpoint+'&precio=5',endpoint+'x'])assert.equal((await b.get(url)).status,404);
  assert.deepEqual(b.calls,[]);
  const response=await b.get(),body=await response.json();
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Object.keys(body).sort(),['itemId','photos','version']);
  assert.deepEqual(Object.keys(body.photos),Object.keys(slots));
  assert.deepEqual(b.calls,['read']);
});
test('Fotos de operador · portada y galería con verificación de sesión y un evento por posición',async()=>{
  const b=lab();
  let {version}=await (await b.get()).json();
  for(const slot of Object.keys(slots)){
    const before={...b.row};
    const response=await b.save({version,slot});
    assert.equal(response.status,200);
    const view=await response.json();
    assert.equal(view.itemId,37);
    assert.notEqual(view.version,version);
    assert.match(view.photos[slot],/\/productos\/37\//);
    assert.deepEqual(b.row,{...before,[slot]:b.row[slot]});
    assert.deepEqual(b.calls.slice(-8),['read','upload','begin','lock','write','event','commit','release']);
    assert.deepEqual(b.events.at(-1),[12,37,slot]);
    version=view.version;
  }
  assert.equal(b.events.length,5);
});
test('Fotos de operador · campos ajenos, actor impuesto, versión, origen y cuota se rechazan antes de subir',async()=>{
  const b=lab();
  for(const fields of [{precio:'1'},{actor:'65'},{slot:'disponible'},{slot:'stock'},{itemId:'37'}])
    assert.equal((await b.save(fields)).status,400);
  assert.equal((await b.save({},{})).status,403);
  assert.equal((await b.save({},{origin:'https://otro.invalid'})).status,403);
  assert.equal((await b.save({},{origin,'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await b.save()).status,409);
  assert.deepEqual(b.calls,['read']);
  const blocked=lab({quota:true});
  assert.equal((await blocked.save()).status,429);
  assert.deepEqual(blocked.calls,[]);
});
test('Fotos de operador · si revocan la sesión durante la carga, la ficha queda intacta',async()=>{
  const b=lab({revoked:true});
  const {version}=await (await b.get()).json();
  assert.equal((await b.save({version})).status,403);
  assert.equal(b.row.cover,null);
  assert.deepEqual(b.calls,['read','read','upload','begin','lock','rollback','release']);
  assert.deepEqual(b.events,[]);
});
test('Fotos de operador · si no se registra el evento se revierte la foto',async()=>{
  const b=lab({failLog:true});
  const {version}=await (await b.get()).json();
  assert.equal((await b.save({version})).status,503);
  assert.equal(b.row.cover,null);
  assert.deepEqual(b.calls.slice(-6),['begin','lock','write','event','rollback','release']);
  assert.deepEqual(b.events,[]);
});
