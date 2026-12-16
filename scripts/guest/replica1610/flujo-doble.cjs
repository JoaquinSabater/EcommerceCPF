'use strict';
// Servicio ficticio de un solo caso a la vez, exclusivo del banco de prueba local.
// Corre en otro proceso, sin dependencias, red ni claves del servidor.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomBytes,createHash}=require('node:crypto');
const file=name=>path.join(__dirname,name);
const read=name=>JSON.parse(fs.readFileSync(file(name),'utf8'));
const write=(name,data)=>fs.writeFileSync(file(name),JSON.stringify(data),{mode:0o600,flag:'wx'});
const keys=(body,expected)=>assert.deepEqual(Object.keys(body).sort(),expected.sort());
const digest=value=>createHash('sha256').update(value).digest('hex');
let event=false,state=false;
function respond(){
  assert.match(path.basename(__dirname),/^prueba-[a-zA-Z0-9_-]+$/);
  assert.equal(fs.statSync(__dirname).mode&0o077,0);
  const request=JSON.parse(fs.readFileSync(0,'utf8'));
  const {route,body,session,customerId}=request;
  const current=read('escenario.json');
  const {code,wa,items,ref,orderId,lose,lines}=current;
  assert.match(session,/^[0-9a-f]{64}$/);
  const action=request.action??(route==='seleccion'?body.action:route);
  const binding=code+'.vinculo';
  if(request.action==='login'){
    keys(request,['session','action']);
    write(binding,{hash:digest(session)});
  }
  assert.equal(read(binding).hash,digest(session));
  fs.appendFileSync(file(code+'.log'),String(action)+'\n',{mode:0o600});
  if(request.action){
    event=true;
    if(action==='link'){
      keys(request,['session','ref','action']);
      assert(wa&&request.ref===ref);
      if(!fs.existsSync(file(code+'.enlace')))write(code+'.enlace',{hash:digest(ref)});
      assert.equal(read(code+'.enlace').hash,digest(ref));
    }else{
      keys(request,['session','action']);
      assert(['login','logout'].includes(action));
      if(action==='logout')write(code+'.salida',{ok:true});
    }
    return {ok:true};
  }
  keys(request,['route','body','session','customerId']);
  assert.equal(customerId,current.customerId);
  assert(!fs.existsSync(file(code+'.salida')));
  if(route==='cuenta'){
    assert.deepEqual(body,{action:'status'});
    return {signedIn:true};
  }
  if(wa)assert.equal(read(code+'.enlace').hash,digest(ref));
  if(route==='estado'){
    state=true;
    assert.equal(body.channel,wa?'whatsapp':'web');
    assert.match(body.cartId,/^[0-9a-f]{32}$/);
    assert.deepEqual(body.items,items);
    if(wa){
      keys(body,['channel','cartId','items','ref','version']);
      assert.equal(body.ref,ref);
      assert.equal(body.version,1);
    }else{
      keys(body,['channel','cartId','items']);
      assert.equal(body.cartId,ref);
    }
    const saved=code+'.acuse';
    return fs.existsSync(file(saved))?{state:'recorded',orderId:read(saved).orderId}:{state:'empty'};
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
  if(result)process.stdout.write(JSON.stringify(event?result:{customerId:read('escenario.json').customerId,...(state?{}:{purchase:'repeat'}),result}));
}catch(e){
  // No imprimir ni guardar datos de sesión, contenidos de la compra o credenciales.
  if(/^prueba-[a-zA-Z0-9_-]+$/.test(path.basename(__dirname))){
    const line=e.stack?.match(/flujo-doble\.cjs:(\d+):/)?.[1]??'desconocida';
    fs.appendFileSync(file('fallo.log'),'Error del doble en línea '+line+'\n',{mode:0o600});
  }
  process.exitCode=1;
}
