// El formulario sólo viaja en el cuerpo de la solicitud al propio servidor.
export async function pendingRequest(body:Record<string,unknown>){
  const r=await fetch('/api/invitado/seleccion',{method:'POST',credentials:'same-origin',cache:'no-store',
    referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error('Solicitud pendiente'),{code:r.status>=500?'NETWORK':r.status===429?'LIMIT':data.code});
  return data;
}
export function pendingNotice(stage?:string){
  if(stage==='processed')return 'Tu pedido ya pasó a definitivo. Consultanos por WhatsApp para seguirlo.';
  if(stage==='approved')return 'Ventas y Administración aprobaron tus datos y tu pedido. Falta que el equipo lo pase a definitivo.';
  if(stage==='review')return 'Tu solicitud requiere revisión. Escribinos por WhatsApp con este número antes de hacer otro pedido.';
  return 'Tu pedido queda bloqueado hasta que lo aprueben Ventas y Administración. El envío se cotiza aparte. Todavía no se reservó mercadería ni se realizó un cobro.';
}
