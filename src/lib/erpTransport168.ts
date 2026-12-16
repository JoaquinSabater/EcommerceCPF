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
