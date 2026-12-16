// WhatsApp · 1.5.5 · Concurrencia, identidad y duración de los borradores del ensayo.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {Pool, PoolConnection, RowDataPacket} from 'mysql2/promise';
import {requireGuestLab,isGuestSku} from './guestCatalog';
import {accountReceipts,checkAccountSeller,conflictingLedger} from './armMode';
import {createCartReader} from './cartStore';

export type Line={sku:string;cantidad:number;unitCents:number;title:string};
export type State={
  revision:number;version:number;accountId:number|null;items:Line[];intent:string;
  signup:boolean;edited:boolean;issued:string;generation:number;expires:number;until:number;
  // Marca persistente para no degradar un borrador del piloto al flujo anterior.
  arm?:{prospectId:number;authId?:number};
  pendingId?:number;
  // Prospecto de origen de una selección retomada por un cliente ya activo.
  existingFrom?:number;
  // 1.6.8 · El origen de autoridad sobrevive a la renovación del enlace.
  // El cerrojo sólo afecta la edición. El acuse se consulta siempre en el ERP.
  erp168?:true;
  // La selección de una réplica tiene una referencia y versión enlazadas
  // en el ERP. Desactivar el modo nunca la migra al contrato anterior.
  replica1610?:true;
  // Identificador del cliente verificado por el ERP. Una interrupción durante
  // useAccount conserva el mismo borrador y bloquea el alta por otra vía.
  replicaClaim?:number;
  linkedItemsHash?:string;
  sendingUntil?:number;
  otp?:{digest:string;until:number;attempts:number};revoked?:boolean;
};
export type Draft={serie:string;titular:string;enlace:string;state:State};
type ReadDB=Pick<Pool,'execute'>;
export type Payload=Record<string,unknown>;
export class Problem extends Error {
  constructor(readonly status:number,readonly code:string){super(code)}
}
export function check(ok:unknown,code='INVALID',status=400):asserts ok {
  if(!ok)throw new Problem(status,code);
}
export const valid=(n:unknown):n is number=>Number.isSafeInteger(n)&&Number(n)>0;
export const ref32=(s:unknown):s is string=>typeof s==='string' && /^[a-f0-9]{32}$/.test(s);
export const ref64=(s:unknown):s is string=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
export const intent=()=>randomBytes(16).toString('hex');
export const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
export function mac(key:string,...parts:unknown[]){
  return createHmac('sha256',key).update(JSON.stringify(parts)).digest('hex');
}
export function same(a:unknown,b:string){
  return ref64(a)&&ref64(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
}
export const DAY=86400000;
export function reference(key:string,d:Draft){
  return mac(key,'wa/link',d.serie,d.titular,d.state.revision,d.state.generation);
}
export function shape(x:unknown,fields:string[]):asserts x is Payload{
  check(x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===fields.length && fields.every(k=>Object.hasOwn(x,k)));
}
export function parseItems(input:unknown,limit:number){
  check(Array.isArray(input)&&input.length>0&&input.length<=limit);
  const used=new Set<string>();
  let sum=0;
  return input.map((row:unknown)=>{
    shape(row,['sku','cantidad','unitCents','title']);
    const {sku,cantidad,unitCents,title}=row;
    check(isGuestSku(sku)&&!used.has(sku)&&valid(cantidad)&&cantidad<=9999&&valid(unitCents)&&unitCents<=2147483647);
    check(typeof title==='string' && title.trim().length && title.length<=255 && !/[<>\p{Cc}\p{Cf}]/u.test(title));
    used.add(sku);
    sum+=unitCents*cantidad;
    check(valid(sum));
    return {sku,cantidad,unitCents,title};
  });
}
export async function transaction<T>(pool:Pool,fn:(cx:PoolConnection)=>Promise<T>){
  const cx=await pool.getConnection();
  try{
    await requireGuestLab(cx);
    await cx.beginTransaction();
    const value=await fn(cx);
    await cx.commit();
    return value;
  }catch(e){await cx.rollback();throw e}
  finally{cx.release()}
}
export async function findDraft(cx:ReadDB,field:'serie'|'enlace',value:string):Promise<Draft|null>{
  const [rows]=await cx.execute<RowDataPacket[]>(
    'SELECT serie,titular,enlace,estado FROM carrito_wa_borradores WHERE '+field+'=? FOR UPDATE',[value]);
  if(!rows.length)return null;
  const {serie,titular,enlace,estado}=rows[0];
  const state:State=typeof estado==='string'?JSON.parse(estado):estado;
  check(ref32(serie)&&ref32(titular)&&ref64(enlace)&&ref32(state.intent)&&valid(state.version)&&valid(state.revision),'CHECK',409);
  if(state.existingFrom!==undefined)check(valid(state.existingFrom)&&valid(state.accountId)&&!state.arm&&!state.pendingId&&!state.signup,'CHECK',409);
  if(state.erp168!==undefined)check(state.erp168===true&&valid(state.accountId)&&!state.arm&&!state.pendingId,'CHECK',409);
  if(state.replicaClaim!==undefined)check(valid(state.replicaClaim)&&state.arm&&!state.signup&&!state.pendingId&&
    state.accountId===null&&!state.otp&&!state.erp168,'CHECK',409);
  if(state.linkedItemsHash!==undefined)check(state.replica1610&&state.existingFrom&&ref64(state.linkedItemsHash),'CHECK',409);
  if(state.replica1610!==undefined)check(state.replica1610===true&&state.erp168&&state.sendingUntil===undefined&&
    !state.signup&&!state.otp&&(state.existingFrom?state.edited&&state.version>1&&valid(state.generation):
      !state.edited&&state.generation===1),'CHECK',409);
  if(state.sendingUntil!==undefined)check(state.erp168&&valid(state.sendingUntil),'CHECK',409);
  if(state.pendingId!==undefined)check(valid(state.pendingId)&&state.arm&&state.accountId===null&&state.signup,'CHECK',409);
  if(state.arm!==undefined)check(state.arm&&valid(state.arm.prospectId)&&
    (state.accountId===null?state.arm.authId===undefined:valid(state.arm.authId)),'CHECK',409);
  state.items=parseItems(state.items,250);
  if(state.replica1610){
    // Preservar la huella emitida originalmente para el prospecto, incluso si
    // luego editó cantidades antes de vincular su cuenta existente.
    const frozen=state.existingFrom?state.linkedItemsHash:state.issued;
    check(frozen===sha(JSON.stringify({items:state.items,accountId:state.accountId})),'CHECK',409);
  }
  return {serie,titular,enlace,state};
}
export async function persist(cx:ReadDB,d:Draft,insert=false){
  if(insert)await cx.execute('INSERT INTO carrito_wa_borradores(serie,titular,enlace,estado) VALUES(?,?,?,?)',
    [d.serie,d.titular,d.enlace,JSON.stringify(d.state)]);
  else await cx.execute('UPDATE carrito_wa_borradores SET enlace=?,estado=? WHERE serie=? AND titular=?',
    [d.enlace,JSON.stringify(d.state),d.serie,d.titular]);
}
export function live(d:Draft|null):asserts d is Draft{
  check(d&&!d.state.revoked&&d.state.expires>Date.now()&&d.state.until>Date.now(),'GONE',404);
}
export async function receipt(cx:ReadDB,state:State){
  check(!state.erp168,'CHECK',409);
  if(state.pendingId){
    const [saved]=await cx.execute<RowDataPacket[]>(
      'SELECT s.pedido_id FROM arm_solicitudes s JOIN carrito_invitado_acuses a ON a.cart_id=UNHEX(s.intento) '+
      'AND s.pedido_id=a.pedido_id AND s.cliente_id=a.cliente_id AND a.huella=UNHEX(s.huella) '+
      "WHERE s.intento=? AND s.pedido_id=? AND s.prospecto_id=? AND s.canal='whatsapp' FOR SHARE",
      [state.intent,state.pendingId,state.arm!.prospectId]);
    check(saved.length===1,'CHECK',409);return state.pendingId;
  }
  const account=state.accountId!==null&&!state.arm;
  if(account)check(!await conflictingLedger(cx,state.intent,true),'USED',409);
  const existing=account&&accountReceipts();
  const [rows]=await cx.execute<RowDataPacket[]>(existing
    ? 'SELECT cliente_id,pedido_id FROM carrito_recompra_acuses WHERE cart_id=UNHEX(?) FOR SHARE'
    : 'SELECT cliente_id,pedido_id FROM carrito_invitado_acuses WHERE cart_id=UNHEX(?) FOR SHARE',[state.intent]);
  if(!rows.length)return undefined;
  check(rows.length===1&&Number(rows[0].cliente_id)===state.accountId&&valid(Number(rows[0].pedido_id)),'CHECK',409);
  return Number(rows[0].pedido_id);
}
export async function enabled(cx:ReadDB,id:number){
  check(await createCartReader(cx).loadAccount(id),'ACCOUNT',403);
  const [rows]=await cx.execute<RowDataPacket[]>(
    'SELECT alta_verificada,condiciones_verificadas,vence,tecnico,vendedor_id,recompra_verificada FROM carrito_invitado_habilitacion WHERE cliente_id=? LIMIT 2',[id]);
  check(rows.length===1&&rows[0].alta_verificada===1&&rows[0].condiciones_verificadas===1&&Number(rows[0].vence)>Date.now()&&[0,1].includes(rows[0].recompra_verificada),'ACCOUNT',403);
  await checkAccountSeller(cx,rows[0]);
}
