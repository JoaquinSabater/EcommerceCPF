// 1.6.7 · Adaptador opcional del alta web. La sesión y la referencia las gestiona el servidor.
import {normalizeGuestProfile} from '@/lib/guestRegistration';
import type {StockPlan} from './StockReview';

export const bridgeEnabled=()=>process.env.NEXT_PUBLIC_GUEST_BRIDGE_V167==='1';
export const bridgeConfirmRejected=(code:unknown)=>typeof code==='string'&&
  ['INVALID','CHANGED','STOCK','LIST','EXPIRED','MINIMUM'].includes(code);

function fail(code:string):never{
  throw Object.assign(new Error('No se pudo verificar la operación'),{code});
}
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
function selection(input:unknown){
  if(!Array.isArray(input)||!input.length||input.length>250)fail('INVALID');
  const seen=new Set<string>();
  return input.map(line=>{
    const {sku,cantidad}=line??{};
    if(typeof sku!=='string'||!/^[A-Z0-9]{7,30}$/.test(sku)||seen.has(sku)||
      !positive(cantidad)||cantidad>9999)fail('INVALID');
    seen.add(sku);
    return {sku,cantidad};
  });
}

// La consulta de faltantes conserva su circuito. Nunca recibe datos del comprador,
// ni la firma de la confirmación, ni campos arbitrarios de los artículos.
export function stockPayload(body:Record<string,unknown>){
  const {action,cartId,proof,expires,quantities,extra}=body;
  if(typeof cartId!=='string'||!/^[a-f0-9]{32}$/.test(cartId))fail('INVALID');
  const base={source:'web',action,cartId,items:selection(body.items)};
  if(action==='stockReview')return base;
  if(action!=='stockApply'||typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof)||
    !positive(expires)||typeof extra!=='string'||(extra!==''&&!/^[A-Z0-9]{7,30}$/.test(extra))||
    !Array.isArray(quantities)||quantities.length>250||
    quantities.some(n=>!Number.isSafeInteger(n)||n<0||n>9999))fail('INVALID');
  return {...base,proof,expires,quantities,extra};
}

// Reproducir sólo los cambios elegidos. Este cálculo queda en la pestaña.
export function expectedStock(basket:unknown,plan:StockPlan,quantities:number[],extra:string){
  const amounts=new Map(selection(basket).map(({sku,cantidad})=>[sku,cantidad]));
  if(plan.lines!==amounts.size||plan.issues.length!==quantities.length)fail('INVALID');
  const changed=new Set<string>();
  plan.issues.forEach(({sku,requested,offered,step},index)=>{
    const n=quantities[index];
    if(changed.has(sku)||amounts.get(sku)!==requested||!Number.isSafeInteger(n)||
      n<0||!Number.isSafeInteger(offered)||offered>requested||n>offered||!positive(step)||n%step)fail('INVALID');
    changed.add(sku);
    if(n)amounts.set(sku,n);
    else amounts.delete(sku);
  });
  if(extra){
    const option=plan.suggestions.find(row=>row.sku===extra);
    if(!option||changed.has(extra)||!positive(option.step))fail('INVALID');
    amounts.set(extra,(amounts.get(extra)??0)+option.step);
  }
  return selection(Array.from(amounts,([sku,cantidad])=>({sku,cantidad})));
}

export function verifiedStock(expected:unknown,received:unknown){
  const selected=selection(expected);
  const actual=new Map(selection(received).map(({sku,cantidad})=>[sku,cantidad]));
  if(actual.size!==selected.length||selected.some(item=>actual.get(item.sku)!==item.cantidad))fail('INVALID');
  return selected;
}

async function post(payload:Record<string,unknown>){
  const response=await fetch('/compra/operar',{
    method:'POST',mode:'same-origin',credentials:'same-origin',cache:'no-store',referrerPolicy:'same-origin',redirect:'error',
    headers:{'Content-Type':'application/json','X-Arm-Version':'1510'},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(25000)
  });
  if(response.status>=500)fail('NETWORK');
  if(response.status===429)fail('LIMIT');
  const data=await response.json();
  if(!data||typeof data!=='object'||Array.isArray(data))fail('NETWORK');
  if(!response.ok||data.code!==undefined){
    if(!response.ok&&typeof data.code==='string'&&
      (bridgeConfirmRejected(data.code)||['ACCESS','REVIEW','USED','OFF','LIMIT','TEMPORARY','ACCOUNT'].includes(data.code)))
      fail(data.code);
    fail('NETWORK');
  }
  return data;
}

// Un estado vacío sólo inicia una revisión nueva. Después de una respuesta perdida
// también puede significar que se perdió la sesión. Nunca habilita otro envío.
function receipt(data:Record<string,unknown>,recovery:boolean){
  const {orderId,stage,pending,convertedLines,totalLines,recovered}=data;
  if(!positive(orderId)||typeof stage!=='string'||!['pending','approved','partial','processed','review'].includes(stage)||
    typeof pending!=='boolean'||(!pending&&stage!=='processed')||
    (recovered!==undefined&&(typeof recovered!=='boolean'||(recovery&&!recovered))))fail('REVIEW');
  if(stage!=='review'||totalLines!==undefined||convertedLines!==undefined){
    if(!positive(totalLines)||totalLines>250||typeof convertedLines!=='number'||
      !Number.isSafeInteger(convertedLines)||convertedLines<0||convertedLines>totalLines||
      ((stage==='pending'||stage==='approved')&&convertedLines!==0)||
      (stage==='partial'&&(!convertedLines||convertedLines===totalLines))||
      (stage==='processed'&&convertedLines!==totalLines))fail('REVIEW');
  }
  return {orderId,stage,pending,convertedLines,totalLines,recovered:recovery||recovered===true};
}

export async function guestBridge(body:Record<string,unknown>){
  const {action}=body;
  if(!bridgeEnabled()||body.source!=='web')fail('OFF');
  if(action==='guestStatus')return receipt(await post({action}),true);
  if(action!=='guestReview'&&action!=='guestConfirm')fail('INVALID');
  const profile=normalizeGuestProfile(body.profile);
  if(!profile)fail('INVALID');
  const items=selection(body.items);
  if(action==='guestReview'){
    const state=await post({action:'guestStatus'});
    // Una sesión con acuse previo no corresponde necesariamente al carrito visible.
    if(state.orderId!==null)return {...receipt(state,true),priorGuest:true};
    const review=await post({action,profile,items});
    if(review.orderId!==undefined)return {...receipt(review,true),priorGuest:true};
    return review;
  }
  const {proof,expires,accepted}=body;
  if(accepted!==true||typeof proof!=='string'||!proof.trim()||!positive(expires))fail('INVALID');
  if(expires<=Date.now())fail('EXPIRED');
  const result=receipt(await post({action,profile,items,accepted,proof,expires}),false);
  if(result.totalLines!==items.length||result.stage==='review')fail('REVIEW');
  return result;
}
