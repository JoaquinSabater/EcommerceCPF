'use strict';
// Fotos 1.6.11. Sólo objetos en memoria, sin conexión a proveedor, ERP ni datos de la tienda.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compileFunction}=require('node:vm');
const {readFileSync}=require('node:fs');
const ts=require('typescript');
const replica={GUEST_REPLICA_V1610:'1',NEXT_PUBLIC_GUEST_REPLICA_V1610:'1',
  CLOUDINARY_CLOUD_NAME:'fotos-lab',NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:'fotos-lab'};
function load(name,env,deps={}){
  const filename=require.resolve('../src/'+name+'.ts'),out={};
  const {outputText}=ts.transpileModule(readFileSync(filename,'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}});
  compileFunction(outputText,['exports','require','process'],{filename})(out,k=>{
    assert(Object.hasOwn(deps,k),k);return deps[k];
  },{env});
  return out;
}
const ref='productos/5/galeria/ensayo_4';
const row={item_id:5,cover:'foto4_url',photo4:ref};
const gallery=env=>load('lib/guestImages',env);
test('Fotos de réplica · sólo la cuenta de ensayo concordante sirve la portada y la galería',()=>{
  const {guestImages}=gallery(replica);
  const here=guestImages(row);
  assert.match(here.image,/^https:\/\/res\.cloudinary\.com\/fotos-lab\/image\/upload\//);
  assert.equal(here.images.length,1);
  const original=gallery({}).guestImages(row);
  assert.equal(guestImages({...row,photo4:original.image}).image,null);
  assert.equal(guestImages({...row,photo4:here.image}).image,here.image);
  const normal=new URL(original.image).pathname.split('/')[1];
  for(const patch of [
    {GUEST_REPLICA_V1610:'0'},{NEXT_PUBLIC_GUEST_REPLICA_V1610:'0'},
    {CLOUDINARY_CLOUD_NAME:undefined},{NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:'otro-lab'},
    ...['',normal,normal.toUpperCase(),'otra/cuenta','cuenta?'].map(x=>({CLOUDINARY_CLOUD_NAME:x,NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME:x}))
  ]){
    const images=gallery({...replica,...patch});
    assert.equal(images.guestImageRoot(),null);
    assert.deepEqual(images.guestImages(row),{image:null,images:[]});
  }
});

function legacy(env){
  const saved=[];
  const deps={
    'next/server':{NextResponse:Response},
    '@/lib/auth':{requireAdmin:()=>({user:{id:5}})},
    '@/lib/guestImages':gallery(env),
    '@/lib/rate-limit':{},
    cloudinary:{v2:{config(){}}},
    '@/data/mysql':{db:{async query(sql,params){
      const names=[...sql.matchAll(/(\w+)\s*=\s*\?/g)].map(m=>m[1]);
      assert.equal(params.length,names.length);
      saved.push(Object.fromEntries(names.map((name,i)=>[name,params[i]])));
      return [{affectedRows:1}];
    }}}};
  return {saved,...load('app/api/actualizar/route',env,deps),...load('app/api/upload-image/route',env,deps)};
}

test('Fotos de réplica · el guardado de texto del editor anterior no puede sobrescribir las cinco posiciones',async()=>{
  const body={item_id:5,descripcion:'Actualizado',destacar:true,activo:true,
    foto_portada:'anterior',foto1_url:'uno',foto2_url:'dos',foto3_url:'tres',foto4_url:'cuatro'};
  const req={url:'https://ensayo.invalid/api/actualizar?id=5',json:async()=>body};
  const original=legacy({});
  assert.equal((await original.PUT(req)).status,200);
  assert.deepEqual(Object.entries(original.saved[0]).filter(([k])=>k.startsWith('foto')),
    Object.entries(body).filter(([k])=>k.startsWith('foto')));
  const textOnly=Object.fromEntries(Object.entries(original.saved[0]).filter(([k])=>!k.startsWith('foto')));
  for(const flags of [replica,{GUEST_REPLICA_V1610:'1'},{NEXT_PUBLIC_GUEST_REPLICA_V1610:'1'}]){
    const lab=legacy(flags);
    const result=await lab.PUT(req);
    assert.equal(result.status,200);
    assert.deepEqual((await result.json()).updatedFields,{destacar:true,activo:true});
    assert.equal(lab.saved.length,1);
    assert.deepEqual(lab.saved[0],textOnly);
    assert.equal((await lab.POST(req)).status,409);
  }
});
