'use strict';
// Administrador de fotos. La sesión, las cargas y el guardado se simulan en memoria.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {compileFunction}=require('node:vm');
const {readFileSync}=require('node:fs');
const origin='https://tienda.example.invalid',url=origin+'/api/admin/items/fotos?id=37';
const version='a'.repeat(64);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const file=new Blob([png],{type:'image/png'});
function compile(name){
  const path=require.resolve('../src/'+name);
  const {outputText}=ts.transpileModule(readFileSync(path,'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  });
  return compileFunction(outputText,['exports','require','process'],{filename:path});
}
const images={};
compile('lib/guestImages.ts')(images,undefined,{env:{}});
const sample=images.guestImages({item_id:37,cover:'productos/37/portada/foto'}).image;
const cloud=new URL(sample).pathname.split('/')[1];
const handler=compile('lib/photoHandler169.ts');
const route=compile('app/api/admin/items/fotos/route.ts');
function build({off=false,auth=200,password=true,expired=false,changed=false,allowed=true,
  wrong=false,otherCloud=false}={}){
  const seen=[];
  const upload_stream=(opts,cb)=>({end:buf=>{
    seen.push('upload');
    assert.equal(opts.overwrite,false);
    assert.equal(opts.resource_type,'image');
    assert.deepEqual(buf,png);
    const id=opts.public_id;
    cb(null,{public_id:id,secure_url:'https://res.cloudinary.com/'+cloud+'/image/upload/v123/'+
      (wrong?id.replace('37/','38/'):id)+'.png',width:1,height:1,format:'png',resource_type:'image'});
  }});
  const api={
    'cloudinary':{v2:{uploader:{upload_stream}}},
    'node:crypto':require('node:crypto'),'@/data/mysql':{db:{}},'@/lib/guestImages':images,
    '@/lib/auth':{requireAdmin:()=>auth===200?{user:{id:3,authenticatedByPassword:password}}:new Response(null,{status:auth})},
    '@/lib/rate-limit':{getRateLimiter:()=>({check:()=>({allowed})}),RateLimitConfigs:{upload:{}}},
    '@/lib/adminPhotos167':{
      readPhotos:async(_,id)=>{seen.push('read');return {itemId:id,photos:{cover:null},version:expired?'b'.repeat(64):version}},
      savePhoto:async(_,id,current,slot,asset,operator)=>{
        assert.equal(operator,undefined);
        seen.push('write');
        if(changed)throw Object.assign(Error(),{code:'CONFLICT'});
        assert.equal(id,37);assert.equal(current,version);
        const folder=slot==='cover'?'portada':'galeria';
        assert.match(asset,new RegExp('^productos/37/'+folder+'/img_[a-f0-9]{32}$'));
        return {itemId:id,version:'c'.repeat(64),photos:{[slot]:images.guestImages({item_id:id,photo:asset}).image}};
      }
    }
  };
  const out={};
  const resolve=name=>{assert(api[name]);return api[name]};
  const processMock={env:{
    NEXT_PUBLIC_ADMIN_PHOTOS_V167:'1',ADMIN_PHOTOS_V167:off?'0':'1',
    CLOUDINARY_CLOUD_NAME:otherCloud?'otra':cloud,CLOUDINARY_API_KEY:'ensayo',CLOUDINARY_API_SECRET:'ensayo'
  }};
  handler(api['@/lib/photoHandler169']={},resolve,processMock);
  route(out,resolve,processMock);
  return {seen,get:()=>out.GET(new Request(url)),save:async(values={},source=origin)=>{
    const body=new FormData();
    for(const [k,v] of Object.entries({slot:'cover',version,file,...values}))body.append(k,v);
    return out.POST(new Request(url,{method:'POST',headers:{Origin:source},body}));
  }};
}
test('Fotos · opción inactiva, invitado, cuenta habitual o sesión sin contraseña quedan fuera',async()=>{
  for(const [opt,status] of [[{off:true},404],[{auth:401},401],[{auth:403},403],[{password:false},403]]){
    const b=build(opt);
    assert.equal((await b.get()).status,status);
    assert.equal((await b.save()).status,status);
    assert.deepEqual(b.seen,[]);
  }
});
test('Fotos · portada y cuatro posiciones. La lectura no transfiere archivos',async()=>{
  for(const slot of ['cover','photo','photo2','photo3','photo4']){
    const b=build(),first=await b.get();
    assert.equal(first.status,200);
    assert.match(first.headers.get('cache-control'),/no-store/);
    const r=await b.save({slot});
    assert.equal(r.status,200);
    const data=await r.json();
    assert.equal(data.itemId,37);
    assert.notEqual(data.version,version);
    assert(data.photos[slot].includes('/productos/37/'));
    assert.deepEqual(b.seen,['read','read','upload','write']);
  }
});
test('Fotos · formato, tamaño, campos, límite, origen y versión se comprueban antes de cargar',async()=>{
  for(const [opt,values,status,source] of [
    [{},{slot:'precio'},400],[{},{otro:'campo'},400],[{},{version:'obsoleta'},400],
    [{},{file:new Blob([png],{type:'image/jpeg'})},415],
    [{},{file:new Blob([new Uint8Array(5242881)],{type:'image/png'})},400],
    [{allowed:false},{},429],[{},{},403,'https://otro.example.invalid'],
    [{expired:true},{},409],[{otherCloud:true},{},503]
  ]){
    const b=build(opt);
    assert.equal((await b.save(values,source)).status,status);
    assert(!b.seen.includes('upload')&&!b.seen.includes('write'));
  }
});
test('Fotos · recurso de otro ítem y conflicto posterior no se anuncian como guardados',async()=>{
  const bad=build({wrong:true});
  assert.equal((await bad.save()).status,503);
  assert.deepEqual(bad.seen,['read','upload']);
  const other=build({changed:true});
  assert.equal((await other.save()).status,409);
  assert.deepEqual(other.seen,['read','upload','write']);
});
