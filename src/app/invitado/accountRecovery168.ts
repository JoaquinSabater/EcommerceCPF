// Cuentas existentes. En la réplica 1.6.11 la recuperación se pide explícitamente
// con la referencia original. Abrir la selección no debe renovar la cotización.
export const erpEnabled=()=>process.env.NEXT_PUBLIC_GUEST_ERP_V168==='1';
export const replicaEnabled=()=>erpEnabled()&&process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1'&&
  process.env.NEXT_PUBLIC_GUEST_REPLICA_V1610==='1';
export const pendingMessage='Todavía no pudimos comprobar si recibimos tu pedido. Verificá su estado acá, sin volver a enviarlo.';
export const usedMessage='Esta referencia ya se usó y no pudimos recuperar el número de pedido. Consultanos por WhatsApp antes de volver a comprar. No reenvíes el pedido.';
export const unavailableMessage='Por ahora no podemos verificar el pedido. Conservamos tu selección y las cantidades. Volvé a revisarlo en unos minutos.';
export const stockMessage='Cambió la disponibilidad. Revisá las cantidades antes de confirmar.';

// Una nueva cotización o un reingreso a la cuenta no acreditan que se haya
// descartado el primer intento. Se requiere acuse o estado vacío conciliado.
export function hasReceipt(data:{orderId?:unknown;recovered?:unknown}){
  return data?.recovered===true&&Number.isSafeInteger(data.orderId)&&Number(data.orderId)>0;
}

// Sólo un rechazo explícito permite editar después de intentar confirmar.
// Un fallo de transporte, un error desconocido o un acuse previo exigen consultar.
export function needsStatus(status:number,code:unknown,confirming:boolean){
  if(code==='ERP_PENDING'||code==='USED'||code==='REVIEW')return true;
  if(!confirming)return false;
  return !(status>=400&&status<500&&typeof code==='string'&&
    ['STOCK','DIFFERENCES','CHANGED','MINIMUM','EXPIRED','CHECK','ACCOUNT','INVALID','STALE'].includes(code));
}

type Item={sku:string;cantidad:number};
type Quote={proof:string;expires:number;minimumCents:number;totalCents:number;canConfirm:boolean;
  lines:(Item&{cents:number;subtotal:number})[]};

// Una respuesta 200 incompleta no libera el bloqueo ni habilita el envío.
export function completeReview(data:Quote,items:Item[]){
  if(!data||typeof data.canConfirm!=='boolean'||typeof data.proof!=='string'||!data.proof||
    !Number.isSafeInteger(data.expires)||data.expires<=0||!Number.isSafeInteger(data.minimumCents)||data.minimumCents<0||
    !Number.isSafeInteger(data.totalCents)||!Array.isArray(data.lines)||!items.length||data.lines.length!==items.length)return false;
  const expected=new Map(items.map(row=>[row.sku,row.cantidad]));
  let total=0;
  for(const row of data.lines){
    if(!row||!expected.has(row.sku)||expected.get(row.sku)!==row.cantidad||
      !Number.isSafeInteger(row.cents)||row.cents<=0||row.cents*row.cantidad!==row.subtotal)return false;
    expected.delete(row.sku);
    total+=row.subtotal;
  }
  return total===data.totalCents;
}
