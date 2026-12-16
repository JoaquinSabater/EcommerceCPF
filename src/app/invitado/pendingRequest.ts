import {bridgeEnabled,bridgeConfirmRejected,guestBridge,stockPayload,verifiedStock} from './guestBridge';
export {bridgeEnabled,bridgeConfirmRejected,expectedStock} from './guestBridge';

// El formulario sólo viaja en el cuerpo de la solicitud al propio servidor.
export async function pendingRequest(body:Record<string,unknown>){
  const webBridge=bridgeEnabled()&&body.source==='web';
  const expected=body.expected;
  if(webBridge){
    if(body.action!=='stockReview'&&body.action!=='stockApply')return guestBridge(body);
    body=stockPayload(body);
  }
  const r=await fetch('/api/invitado/seleccion',{method:'POST',credentials:'same-origin',cache:'no-store',
    referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
  const data=await r.json();
  if(!r.ok)throw Object.assign(new Error('Solicitud pendiente'),{code:r.status>=500?'NETWORK':r.status===429?'LIMIT':data.code});
  if(webBridge&&body.action==='stockApply')return {items:verifiedStock(expected,data?.items)};
  return data;
}
// Una marca por pestaña, sin ficha ni precios. Nunca consultar una operación
// pendiente en otro circuito, aun si se cambió la opción durante una actualización.
export function bridgeRecovery(storage:Storage,recovery:string,active:boolean){
  const marker=storage.getItem(recovery+'.bridge167');
  const legacy=storage.getItem(recovery);
  if(marker!==null){
    // La consulta de una operación anterior nunca acredita el envío del carrito actual.
    // Si falta el tipo en una marca antigua, también se conserva la selección.
    const parts=/^([a-f0-9]{32})(?:\.(prior|[1-9][0-9]{0,2}))?$/.exec(marker);
    if(active&&!legacy&&parts){
      const expected=parts[2]&&parts[2]!=='prior'?Number(parts[2]):null;
      if(expected===null||expected<=250)return {kind:'status',id:parts[1],expected} as const;
    }
    return {kind:'blocked'} as const;
  }
  return {kind:active&&legacy?'blocked':'none'} as const;
}

export async function bridgeRequest(body:Record<string,unknown>,storage:Storage,recovery:string){
  const marker=recovery+'.bridge167';
  const prior=bridgeRecovery(storage,recovery,bridgeEnabled());
  const {action,cartId}=body;
  if(!bridgeEnabled()||body.source!=='web'||typeof cartId!=='string'||!/^[a-f0-9]{32}$/.test(cartId)||
    prior.kind==='blocked'||(prior.kind==='status'&&(action!=='guestStatus'||cartId!==prior.id)))
    throw Object.assign(Error(),{code:'REVIEW'});
  if(action==='guestConfirm'){
    if(!Array.isArray(body.items)||!body.items.length||body.items.length>250)throw Object.assign(Error(),{code:'INVALID'});
    storage.setItem(marker,cartId+'.'+body.items.length);
  }
  try{
    const result=await pendingRequest(body);
    if(action==='guestStatus'){
      if(prior.kind!=='status'||prior.expected===null)return {...result,priorGuest:true};
      if(result.totalLines!==prior.expected||result.stage==='review')throw Object.assign(Error(),{code:'REVIEW'});
    }
    return result;
  }catch(error){
    const code=(error as {code?:unknown}|null)?.code;
    if(action==='guestConfirm'&&bridgeConfirmRejected(code))storage.removeItem(marker);
    if(action==='guestReview'&&(code==='REVIEW'||code==='USED'))storage.setItem(marker,cartId+'.prior');
    throw error;
  }
}

export type Progress={stage?:string;convertedLines?:number;totalLines?:number;priorGuest?:boolean};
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
