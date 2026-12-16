'use strict';
// Servicio ficticio de un solo caso a la vez, exclusivo del banco de prueba local.
// Corre en otro proceso, sin dependencias, red ni claves del servidor.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const file=name=>path.join(__dirname,name);
const read=name=>JSON.parse(fs.readFileSync(file(name),'utf8'));
const write=(name,data)=>fs.writeFileSync(file(name),JSON.stringify(data),{mode:0o600,flag:'wx'});
const keys=(body,expected)=>assert.deepEqual(Object.keys(body).sort(),expected.sort());
function respond(){
  assert.match(path.basename(__dirname),/^prueba-[a-zA-Z0-9_-]+$/);
  assert.equal(fs.statSync(__dirname).mode&0o077,0);
  const request=JSON.parse(fs.readFileSync(0,'utf8'));
  keys(request,['route','body','session','customerId']);
  const {route,body,session,customerId}=request;
  const current=read('escenario.json');
  const {code,wa,items,ref,orderId,lose,lines}=current;
  assert.match(session,/^[0-9a-f]{64}$/);
  assert.equal(session,current.session);
  assert.equal(customerId,current.customerId);
  const action=route==='seleccion'?body.action:route;
  fs.appendFileSync(file(code+'.log'),String(action)+'\n',{mode:0o600});
  if(route==='cuenta'){
    assert.deepEqual(body,{action:'status'});
    return {signedIn:true};
  }
  const confirm=action===(wa?'confirm':'confirmar');
  assert(confirm||action===(wa?'review':'revisar'));
  assert.equal(route,wa?'seleccion':action);
  const accept=confirm?['proof','expires','accepted']:[];
  if(wa){
    keys(body,['ref','version','action',...accept]);
    assert.equal(body.ref,ref);
    assert.equal(body.version,1);
  }else{
    keys(body,['cartId','items',...accept,...(!confirm&&body.previousCents?['previousCents']:[])]);
    assert.equal(body.cartId,ref);
    assert.deepEqual(body.items,items);
    if(body.previousCents)assert.deepEqual(body.previousCents,lines.map(l=>l.cents));
  }
  const saved=code+'.acuse',quote=code+'.revision';
  if(!confirm){
    if(fs.existsSync(file(saved)))return {orderId:read(saved).orderId,recovered:true};
    const proof=randomBytes(32).toString('hex'),expires=Date.now()+600000;
    write(quote,{proof,expires});
    return {lines,totalCents:20500,canConfirm:true,proof,expires};
  }
  assert.equal(body.accepted,true);
  assert.deepEqual({proof:body.proof,expires:body.expires},read(quote));
  assert(body.expires>Date.now());
  write(saved,{orderId});
  // Simular una caída después de registrar. Otro intento de escritura hace fallar el ensayo.
  if(lose)return;
  return {orderId,repeated:false};
}
try{
  const result=respond();
  if(result)process.stdout.write(JSON.stringify({customerId:read('escenario.json').customerId,purchase:'repeat',result}));
}catch(e){
  // No imprimir ni guardar datos de sesión, contenidos de la compra o credenciales.
  if(/^prueba-[a-zA-Z0-9_-]+$/.test(path.basename(__dirname))){
    const line=e.stack?.match(/flujo-doble\.cjs:(\d+):/)?.[1]??'desconocida';
    fs.appendFileSync(file('fallo.log'),'Error del doble en línea '+line+'\n',{mode:0o600});
  }
  process.exitCode=1;
}
