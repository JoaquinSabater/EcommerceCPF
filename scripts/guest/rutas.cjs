'use strict';
// 1.0 · 14/12/2026 · Dirección y Tecnología. Rutas del carrito invitado sin servicios.
// Inicio de sesión sintético, validación real de cookies y campos, resultados de negocio simulados.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {compileFunction}=require('node:vm'),{createRequire}=require('node:module');
const {randomBytes,createHmac,timingSafeEqual}=require('node:crypto');
const net=require('node:net'),dns=require('node:dns');
const forbid=()=>{throw Error('Sin red en el ensayo de rutas')};
net.Socket.prototype.connect=net.Server.prototype.listen=dns.lookup=dns.promises.lookup=globalThis.fetch=forbid;
const shop=path.resolve(__dirname,'../..'),src=path.join(shop,'src');
const local=createRequire(path.join(shop,'package.json'));
const {NextRequest}=local('next/server'),jwt=local('jsonwebtoken'),ts=local('typescript');
const origin='https://tienda.invalid',key=randomBytes(32).toString('hex');
const settings=Object.freeze({NEXT_PUBLIC_GUEST_CART:'1',GUEST_CART_ENABLED:'1',GUEST_CART_CHECKOUT:'1',
  GUEST_CART_ORIGIN:origin,GUEST_FIRST_MIN_CENTS:'20000',GUEST_REPEAT_MIN_CENTS:'0',JWT_SECRET:key});
const env={...settings},cache=new Map();
let sql=0,contexto;
const sinSQL=()=>{sql++;throw Error('Acceso inesperado a datos')};
const db=Object.freeze({getConnection:sinSQL,query:sinSQL,execute:sinSQL});
function load(ruta,desde=src){
  if(ruta==='node:crypto')return require(ruta);
  if(ruta==='jsonwebtoken'||ruta==='next/server')return local(ruta);
  const nombre=ruta.startsWith('@/')?path.resolve(src,ruta.slice(2)):path.resolve(desde,ruta);
  const file=nombre.endsWith('.ts')?nombre:nombre+'.ts';
  assert(file.startsWith(src+path.sep));
  if(file===path.join(src,'data/mysql.ts'))return {db};
  if(cache.has(file))return cache.get(file);
  assert.equal(fs.realpathSync(file),file);
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true
  }});
  const out={};cache.set(file,out);
  compileFunction(js.outputText,['exports','require','process','console'],{filename:file})(
    out,dep=>load(dep,path.dirname(file)),{env},{log(){},warn(){},error(){},info(){}});
  return out;
}
const real=load('lib/guestOrder');
const carrito={cartId:randomBytes(16).toString('hex'),items:[{sku:'TEST0001',cantidad:300}]};
const cotizacion={lines:[{...carrito.items[0],title:'Funda de prueba',model:'X1',step:1,cents:75,subtotal:22500}],
  totalCents:22500,minimumCents:20000,proof:randomBytes(32).toString('hex'),expires:Date.now()+900000};
const cierre={...carrito,proof:cotizacion.proof,expires:cotizacion.expires};
const recibo={orderId:102,repeated:false};
async function pedido(accion,args){
  const [conexion,id,body,policy]=accion==='revisar'?args:[db,...args];
  contexto.pasos.push({accion,dbLocal:conexion===db,id,body,policy});
  if(contexto.tipo==='validar')return accion==='revisar'?real.reviewGuest(...args):real.confirmGuest(...args);
  if(contexto.tipo==='fallo')throw Error('ERROR_INTERNO_DE_PRUEBA');
  if(contexto.tipo==='conflicto')throw new real.GuestIssue(contexto.codigo,contexto.sku);
  if(contexto.tipo==='exito')return accion==='revisar'?cotizacion:recibo;
  throw Error('No debía consultar el pedido');
}
cache.set(path.join(src,'lib/guestOrder.ts'),{...real,
  reviewGuest:(...args)=>pedido('revisar',args),confirmGuest:(...args)=>pedido('confirmar',args)});
const rutas=Object.fromEntries(['revisar','confirmar'].map(k=>[k,load('app/api/invitado/'+k+'/route.ts')]));
const persona={id:37,cuil:'PRUEBA',authenticatedByPassword:true};
function cookies(o={}){
  const datos={...persona,...o.datos},registrado={...datos,...o.usuario};
  const token=jwt.sign(datos,o.otraClave?randomBytes(32):key,{algorithm:'HS256',expiresIn:o.vencido?-30:600});
  const partes=[];
  if(!o.sinToken)partes.push('auth_token='+token);
  if(!o.sinUsuario)partes.push('auth_user='+encodeURIComponent(o.roto?'{':JSON.stringify(registrado)));
  if(o.prospecto)partes.push('prospecto_token=prueba');
  return partes.join('; ');
}
function flujo(texto){
  const bytes=Buffer.from(texto);
  return new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=4096)c.enqueue(bytes.subarray(i,i+4096));c.close()}});
}
let etapa='inicio',total=0;
const totales={};
async function caso(accion,nombre,status,codigo,o={}){
  etapa=accion+' · '+nombre;
  Object.assign(env,settings,o.env||{});
  contexto={tipo:o.tipo,codigo,sku:o.sku,pasos:[]};
  const headers=new Headers({'content-type':'application/json; charset=UTF-8','origin':origin,'sec-fetch-site':'same-origin'});
  if(!o.anonimo)headers.set('cookie',cookies(o.sesion));
  for(const [k,v] of Object.entries(o.headers||{}))if(v===null)headers.delete(k);else headers.set(k,v);
  const payload=accion==='revisar'?carrito:cierre;
  const body=Object.hasOwn(o,'raw')?o.raw:JSON.stringify(Object.hasOwn(o,'body')?o.body:payload);
  const req=new NextRequest(origin+'/api/invitado/'+accion,{method:o.method||'POST',headers,body,duplex:'half'});
  const res=await rutas[accion].POST(req);
  assert.equal(res.status,status);
  assert.match(res.headers.get('cache-control'),/private.*no-store/);
  assert.equal(res.headers.get('x-content-type-options'),'nosniff');
  assert.equal(res.headers.get('x-robots-tag'),'noindex');
  assert(!res.headers.has('set-cookie')&&!res.headers.has('location'));
  const json=await res.json();
  const respuesta=codigo?{code:codigo,...(o.sku?{sku:o.sku}:{})}:accion==='revisar'?
    {...cotizacion,canConfirm:env.GUEST_CART_CHECKOUT==='1'}:recibo;
  assert.deepEqual(json,respuesta);
  assert.equal(sql,0);
  assert.equal(contexto.pasos.length,o.tipo?1:0);
  if(o.tipo){
    const p=contexto.pasos[0];
    assert(p.dbLocal&&p.accion===accion&&p.id===37);
    assert(p.policy.first===20000&&p.policy.repeat===0);
    const esperado=createHmac('sha256',key).update('cpf/guest-checkout/v1:'+origin).digest();
    assert(Buffer.isBuffer(p.policy.key)&&timingSafeEqual(esperado,p.policy.key));
    if(o.tipo==='exito')assert.deepEqual(p.body,payload);
  }
  total++;totales[accion]=(totales[accion]||0)+1;
}
(async()=>{
  for(const accion of Object.keys(rutas)){
    assert.equal(rutas[accion].runtime,'nodejs');
    assert.equal(rutas[accion].dynamic,'force-dynamic');
    const revisar=accion==='revisar',payload=revisar?carrito:cierre;
    const test=(...args)=>caso(accion,...args);
    await test('habilitación cliente desactivada',404,'OFF',{env:{NEXT_PUBLIC_GUEST_CART:'0'}});
    await test('habilitación servidor desactivada',404,'OFF',{env:{GUEST_CART_ENABLED:'0'}});
    await test('habilitación ambigua',404,'OFF',{env:{GUEST_CART_ENABLED:'true'}});
    await test('entorno sin origen',503,'OFF',{env:{GUEST_CART_ORIGIN:''}});
    await test('origen inseguro configurado',503,'OFF',{env:{GUEST_CART_ORIGIN:'http://tienda.invalid'}});
    await test('configuración insuficiente',503,'OFF',{env:{JWT_SECRET:''}});
    if(revisar)await test('revisión sin habilitar cierre',200,null,{env:{GUEST_CART_CHECKOUT:'0'},tipo:'exito'});
    else await test('confirmación deshabilitada',404,'OFF',{env:{GUEST_CART_CHECKOUT:'0'}});
    await test('origen ausente',403,'ORIGIN',{headers:{origin:null}});
    await test('origen ajeno',403,'ORIGIN',{headers:{origin:'https://otra.invalid'}});
    await test('origen no coincidente',403,'ORIGIN',{headers:{'sec-fetch-site':'cross-site'}});
    await test('origen del mismo sitio',403,'ORIGIN',{headers:{'sec-fetch-site':'same-site'}});
    await test('método distinto',403,'ORIGIN',{method:'PUT'});
    await test('sin sesión',401,'LOGIN',{anonimo:true});
    for(const [nombre,sesion] of Object.entries({
      sinToken:{sinToken:true},sinUsuario:{sinUsuario:true},usuarioIncompleto:{roto:true},
      sesionSinComprobante:{datos:{authenticatedByPassword:undefined}},sinValidacion:{datos:{authenticatedByPassword:false}},
      firmaDistinta:{otraClave:true},vencido:{vencido:true},otroTitular:{usuario:{id:38}},otroDocumento:{usuario:{cuil:'OTRO'}}
    }))await test(nombre,401,'LOGIN',{sesion});
    for(const [nombre,sesion] of Object.entries({
      administrador:{datos:{isAdmin:true}},administradorNumerico:{datos:{isAdmin:1}},
      prospecto:{prospecto:true},titularCero:{datos:{id:0}},idNoEntero:{datos:{id:1.5}},idTexto:{datos:{id:'37'}}
    }))await test(nombre,403,'ACCOUNT',{sesion});
    await test('mínimo no aplicable',409,'CHECK',{env:{GUEST_FIRST_MIN_CENTS:'1000'}});
    await test('mínimo faltante',409,'CHECK',{env:{GUEST_FIRST_MIN_CENTS:undefined}});
    await test('mínimo de reposición inválido',409,'CHECK',{env:{GUEST_REPEAT_MIN_CENTS:'-1'}});
    await test('contenido cualitativamente incorrecto',400,'INVALID',{headers:{'content-type':'text/plain'}});
    await test('cuerpo vacío',400,'INVALID',{raw:null});
    await test('json truncado',400,'INVALID',{raw:'{"items":['});
    await test('longitud declarada excesiva',400,'INVALID',{headers:{'content-length':'24577'}});
    const base=JSON.stringify(payload),limite=base.padEnd(24576,' ');
    await test('límite exacto en tramos',200,null,{raw:flujo(limite),tipo:'exito'});
    await test('exceso de un byte, sin longitud declarada',400,'INVALID',{raw:flujo(limite+' ')});
    await test('exceso sin confiar en la cabecera',400,'INVALID',{raw:flujo(limite+' '),headers:{'content-length':'120'}});
    const extra={...payload.items[0],precio:0.01};
    for(const [nombre,body] of Object.entries({
      usuarioImpuesto:{...payload,clienteId:38},importeImpuesto:{...payload,totalCents:1},
      precioImpuesto:{...payload,items:[extra]},unidadesNulas:{...payload,items:[{sku:'TEST0001',cantidad:0}]},
      codigoDuplicado:{...payload,items:[payload.items[0],payload.items[0]]},seleccionVacia:{...payload,items:[]},
      identificadorInvalido:{...payload,cartId:'1'},camposIncorrectos:revisar?cierre:carrito
    }))await test(nombre,400,'INVALID',{body,tipo:'validar'});
    for(const code of ['ACCOUNT','CHANGED','EXPIRED','MINIMUM','CHECK','USED']){
      await test('traducción '+code,code==='ACCOUNT'?403:409,code,{tipo:'conflicto',sku:code==='CHANGED'?'TEST0001':undefined});
    }
    await test('excepción interna sin detalles',503,'UNAVAILABLE',{tipo:'fallo'});
    await test('válida con origen presente y sin fetch-site',200,null,{headers:{'sec-fetch-site':null},tipo:'exito'});
    await test('válida',200,null,{tipo:'exito'});
    console.log('PASS '+accion+' · '+totales[accion]+' casos');
  }
  console.log('PASS '+total+' casos · NextRequest, autenticación y validación reales. Sin red, SQL ni pedidos.');
})().catch(e=>{
  // No imprimir cuerpo, cookies, firmas, claves, objetos de sesión ni valores de la aserción.
  console.error('FALLO · '+etapa+' · '+e.name+' · '+String(e.stack||'').split('\n').filter(x=>x.includes('rutas.cjs:')).join(' ').slice(0,260));
  process.exitCode=1;
});
