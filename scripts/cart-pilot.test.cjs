const test=require('node:test'),assert=require('node:assert/strict');
const {randomBytes,createHmac}=require('node:crypto');
const {pilotConfig,internalCart}=require('../src/lib/cartPilot.ts');
const key=randomBytes(32).toString('hex'),origin='https://tienda.invalid',endpoint=origin+'/api/carrito/interno';
const env={CART_PILOT_ENABLED:'1',NEXT_PUBLIC_CART_PILOT:'1',CART_PILOT_SIGNING_KEY:key,JWT_SECRET:randomBytes(32).toString('hex'),
  CART_PILOT_CLIENT_IDS:'37',CART_PILOT_ORIGIN:origin,CART_PILOT_MIN_CENTS:'200',CART_PILOT_MAX_SECONDS:'3600'};
const cfg=pilotConfig(env);
const input={action:'issue',clientId:37,seriesId:'prueba',revision:1,requested:true,approved:true,items:[{sku:'PRUEBA01',cantidad:2,unitCents:110}]};
function run({changes={},offset=0,headers={},wrong=false,missing=false}={}){
 const now=Date.now(),time=String(now+offset),stats={issues:0,revocations:0,reads:0};
 const data=JSON.stringify({...input,expiresAtMs:now+60000,...changes});
 const signature=createHmac('sha256',Buffer.from(key,'hex')).update('POST\n'+endpoint+'\n'+time+'\n').update(data).digest('hex');
 const req=new Request(endpoint,{method:'POST',headers:{'content-type':'application/json','x-cpf-time':time,
  ...(!missing?{'x-cpf-signature':signature}:{}),...headers},body:wrong?data+' ':data});
 const result=internalCart(req,cfg,{account:async id=>{stats.reads++;return {subject:'cliente:'+id,role:'cliente',enabled:true}},
  issue:async()=>{stats.issues++;return 'G'.repeat(43)},revoke:async()=>{stats.revocations++;return true}},now);
 return {stats,result};
}
test('Apagado predeterminado y cierre separado, sin mínimos o plazos implícitos',()=>{
 assert.equal(pilotConfig({}),null);assert.equal(cfg.allowCheckout,false);
 for(const name of Object.keys(env))assert.equal(pilotConfig({...env,[name]:undefined}),null);
 for(const bad of [{CART_PILOT_ORIGIN:'http://local.invalid'},{CART_PILOT_CLIENT_IDS:'37,*'},{CART_PILOT_SIGNING_KEY:env.JWT_SECRET}])
    assert.equal(pilotConfig({...env,...bad}),null);
});
test('Emite sólo fragmento de la tienda sin poner datos en la URL',async()=>{
 const {stats,result}=run(),r=await result;assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{url:origin+'/#pedido='+'G'.repeat(43)});assert.equal(stats.issues,1);
});
for(const [label,bad] of [['firma ausente',{missing:true}],['cambio de bytes',{wrong:true}],
 ['reloj vencido',{offset:-61000}],['origen navegador',{headers:{origin}}],['sesión adjunta',{headers:{cookie:'ficticio=1'}}],
 ['otra cuenta',{changes:{clientId:38}}],['cantidad aproximada',{changes:{items:[{sku:'PRUEBA01',cantidad:2.1,unitCents:110}]}}],
 ['mínimo',{changes:{items:[{sku:'PRUEBA01',cantidad:1,unitCents:110}]}}],
 ['doble SKU',{changes:{items:[...input.items,...input.items]}}],['conformidad ausente',{changes:{approved:false}}],
 ['plazo excesivo',{changes:{expiresAtMs:Date.now()+50000000}}],['campo desconocido',{changes:{other:true}}]]){
 test('No consulta datos ante '+label, async()=>{
  const {stats,result}=run(bad);assert.equal((await result).status,404);assert.equal(stats.reads+stats.issues+stats.revocations,0);
 });
}
