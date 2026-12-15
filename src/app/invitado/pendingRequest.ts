// El formulario sólo viaja en el cuerpo de la solicitud al propio servidor.
export async function pendingRequest(body:Record<string,unknown>){
  const r=await fetch('/api/invitado/seleccion',{method:'POST',credentials:'same-origin',cache:'no-store',
    referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error('Solicitud pendiente'),{code:r.status>=500?'NETWORK':r.status===429?'LIMIT':data.code});
  return data;
}
export type Progress={stage?:string;convertedLines?:number;totalLines?:number};
export function pendingNotice(progress?:Progress){
  const {stage,convertedLines:done=0,totalLines:total=0}=progress??{};
  const notices=process.env.NEXT_PUBLIC_GUEST_NOTICES_V163==='1';
  if(notices&&stage==='pending')return 'Recibimos tu pedido. Podés cerrar esta página. Ventas y Administración van a revisar tus datos. Te avisaremos por los canales habilitados. El envío se cotiza aparte. Todavía no hay reserva de mercadería ni cobro.';
  if(notices&&stage==='processed')return 'Ya procesamos todos los códigos de tu pedido. Consultá Mis pedidos para ver el estado. El despacho se informa por separado.';
  if(stage==='partial'&&Number.isSafeInteger(done)&&Number.isSafeInteger(total)&&done>0&&total>done&&total<=250){
    const left=total-done;
    return `Ya procesamos ${done} de ${total} códigos. ${left===1?'Queda 1 pendiente':'Quedan '+left+' pendientes'}. Podés volver a consultar este pedido sin enviarlo de nuevo.`;
  }
  if(stage==='processed')return 'Ya procesamos todos los códigos de tu pedido. Consultanos por WhatsApp para seguirlo.';
  if(stage==='approved')return 'Ventas y Administración aprobaron tus datos. Tu pedido está en revisión. No hace falta que vuelvas a enviarlo.';
  if(stage==='partial'||stage==='review')return 'Tu solicitud requiere revisión. Escribinos por WhatsApp con este número antes de hacer otro pedido.';
  return 'Recibimos tu pedido. Queda pendiente hasta que Ventas y Administración aprueben tus datos. El envío se cotiza aparte. Todavía no se reservó mercadería ni se realizó un cobro.';
}
