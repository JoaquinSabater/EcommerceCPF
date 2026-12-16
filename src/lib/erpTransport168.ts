// Puerto interno de ensayo, no representa una API publicada del sistema de gestión.
// El adaptador definitivo debe autenticar al servidor y traducir el contrato acordado.
export type Request168={
  schema:'account/168'; action:'status'|'review'|'confirm';
  operation:string; channel:'web'|'whatsapp'; customerId:number; selection:string;
  link?:{series:string;version:number;prospectId?:number};
  items?:{sku:string;cantidad:number}[]; revision?:string;
};

export async function exchange168(input:Request168):Promise<unknown>{
  // Sólo simulador en la misma máquina. Destino ajeno a los datos del navegador.
  const port=process.env.GUEST_ERP_168_LAB_PORT;
  if(!port||!/^\d{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535)throw Error('LAB');
  const response=await fetch('http://127.0.0.1:'+port+'/account/168',{
    method:'POST',cache:'no-store',redirect:'error',credentials:'omit',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    signal:AbortSignal.timeout(4000),body:JSON.stringify(input)
  });
  const cap=512*1024;
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>cap||
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'){
    await response.body?.cancel();
    throw Error('RESPONSE');
  }
  const reader=response.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.byteLength;
      if(size>cap){await reader.cancel();throw Error('SIZE')}
      chunks.push(part.value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }finally{reader.releaseLock()}
}

// Laboratorio 1.6.10. Canal privado entre procesos, sin sockets expuestos,
// sin shell, sin heredar secretos de la aplicación y sin reintentar escrituras.
// El adaptador resuelve la huella contra su propia sesión ERP revocable.
export type Exchange1610={
  route:'cuenta'|'revisar'|'confirmar'|'seleccion'|'estado';
  body:Record<string,unknown>; session:string; customerId:number;
};
export async function exchange1610(request:Exchange1610):Promise<unknown>{
  return runPrivate(process.env.GUEST_ERP_1610_BRIDGE,request,32768);
}

// Separar eventos de sesión/CRM del canal comercial. Ninguna ruta se recibe del cliente.
export type Event1611=
  | {action:'login'|'logout';session:string}
  | {action:'link';session:string;ref:string}
  | {action:'emitirCodigo';ref:string}
  | {action:'verify';session:string;ref:string;code:string}
  | {action:'useAccount';session:string;ref:string;version:number};

export async function event1611(event:Event1611):Promise<unknown>{
  const hex=(x:string)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  const names={login:2,logout:2,link:3,emitirCodigo:2,verify:4,useAccount:4} as const;
  if(!Object.hasOwn(names,event.action)||Object.keys(event).length!==names[event.action]||
     (event.action!=='emitirCodigo'&&!hex(event.session))||
     (event.action!=='login'&&event.action!=='logout'&&(!('ref' in event)||!hex(event.ref)))||
     (event.action==='verify'&&(typeof event.code!=='string'||!/^\d{8}$/.test(event.code)))||
     (event.action==='useAccount'&&(!Number.isSafeInteger(event.version)||event.version<1)))throw Error('EVENT');
  const response=await runPrivate(process.env.GUEST_ERP_1611_EVENTS,event,1024);
  if(['login','logout','link'].includes(event.action)){
    if(!response||typeof response!=='object'||Object.keys(response).length!==1||
       !('ok' in response)||response.ok!==true)throw Error('EVENT');
  }
  return response;
}

async function runPrivate(bridge:string|undefined,request:Exchange1610|Event1611,limit:number):Promise<unknown>{
  const {execFile}=await import('node:child_process');
  const binary=bridge?.endsWith('.php')?process.env.GUEST_ERP_1610_PHP:process.execPath;
  if(!bridge?.startsWith('/')||!binary?.startsWith('/')||!/^\/.+\.(cjs|php)$/.test(bridge)||
     process.env.GUEST_REPLICA_V1610!=='1'||process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610!=='1')throw Error('LAB');
  const input=JSON.stringify(request);
  if(Buffer.byteLength(input)>limit)throw Error('SIZE');
  return new Promise((resolve,reject)=>{
    const fail=()=>reject(Error('BRIDGE'));
    const child=execFile(binary,[bridge],{
      env:{LANG:'C',TZ:'UTC',NODE_ENV:'test'},timeout:5500,killSignal:'SIGKILL',maxBuffer:524288,encoding:null,shell:false
    },(err,out,diagnostic)=>{
      if(err||diagnostic.length)return fail();
      try{resolve(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out)))}catch{fail()}
    });
    if(!child.stdin)return fail();
    child.stdin.on('error',fail);
    child.stdin.end(input);
  });
}
