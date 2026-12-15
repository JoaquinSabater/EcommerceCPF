// 1.5.7 · Conector interno de ensayo. La transacción y el bloqueo del borrador
// pertenecen al llamador. Ninguna operación habilita cuentas ni escribe en el ERP.
import type {Pool,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';
import {verifiedArmSeller} from './armMode';
import {check,ref32,shape,valid} from './waDraft';

type DB=Pick<Pool,'execute'>;
const CAPTOR='ARM_CAPTACION_DIGITAL';
const origins=['web','campana','referido','organico','otro'] as const;
export type ArmCapture={
  prospectId:number;
  commerce:string;
  origin:typeof origins[number];
  originRef:string;
};
export type OpportunityStatus={
  captor:typeof CAPTOR;
  stage:string;
  nextAction:string;
  converted:boolean;
  accountId:number|null;
  orderId:number|null;
};

async function rows(cx:DB,sql:string,params:(string|number)[]){
  return (await cx.execute<RowDataPacket[]>(sql,params))[0];
}

async function guard(cx:DB,series:string,subject:string){
  check(process.env.GUEST_ARM_V156==='1','OFF',404);
  check(ref32(series)&&ref32(subject));
  await requireGuestLab(cx);
}

async function locked(cx:DB,series:string,subject:string){
  const found=await rows(cx,
    'SELECT * FROM arm_oportunidades WHERE serie=? FOR UPDATE',[series]);
  if(!found.length)return null;
  const o=found[0];
  check(found.length===1&&o.titular===subject&&o.captador===CAPTOR&&o.canal==='whatsapp'&&
    valid(Number(o.prospecto_id))&&ref32(o.comercio)&&ref32(o.origen_ref)&&
    (o.cliente_id===null||valid(Number(o.cliente_id)))&&
    (o.pedido_id===null||valid(Number(o.pedido_id))),'CHECK',409);
  return o;
}

async function status(cx:DB,series:string):Promise<OpportunityStatus>{
  const found=await rows(cx,
    'SELECT captador,etapa,proxima_accion,convertido,cliente_id,pedido_id FROM arm_bandeja WHERE serie=?',[series]);
  check(found.length===1&&found[0].captador===CAPTOR,'CHECK',409);
  const row=found[0];
  return {captor:CAPTOR,stage:row.etapa,nextAction:row.proxima_accion,converted:Number(row.convertido)===1,
    accountId:row.cliente_id===null?null:Number(row.cliente_id),
    orderId:row.pedido_id===null?null:Number(row.pedido_id)};
}

export async function opportunityStatus(cx:DB,series:string,subject:string){
  await guard(cx,series,subject);
  if(!await locked(cx,series,subject))return null;
  return status(cx,series);
}

export async function captureOpportunity(cx:DB,series:string,subject:string,capture:unknown){
  await guard(cx,series,subject);
  shape(capture,['prospectId','commerce','origin','originRef']);
  const {prospectId,commerce,origin,originRef}=capture;
  check(valid(prospectId)&&ref32(commerce)&&ref32(originRef)&&
    typeof origin==='string'&&origins.some(x=>x===origin));
  // Un reintento idéntico es inocuo. Una colisión por cualquiera de las otras
  // dos claves únicas no autoriza cambiar el primer origen, la serie ni el titular.
  await cx.execute(
    'INSERT INTO arm_oportunidades(prospecto_id,comercio,serie,titular,captador,canal,origen,origen_ref) '+
    'VALUES(?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE serie=serie',
    [prospectId,commerce,series,subject,CAPTOR,'whatsapp',origin,originRef]);
  const o=await locked(cx,series,subject);
  check(o&&Number(o.prospecto_id)===prospectId&&o.comercio===commerce&&o.origen===origin&&
    o.origen_ref===originRef,'CHECK',409);
  return status(cx,series);
}

export async function requestOpportunity(cx:DB,series:string,subject:string){
  await guard(cx,series,subject);
  const o=await locked(cx,series,subject);
  check(o&&o.cliente_id===null,'ACCOUNT',403);
  if(!o.solicitada)await cx.execute('UPDATE arm_oportunidades SET solicitada=1 WHERE serie=?',[series]);
  return status(cx,series);
}

// Revalidar después de los bloqueos. Una nueva referencia requiere conciliación
// explícita y un pedido preliminar anterior jamás se migra por este camino.
async function validate(cx:DB,o:RowDataPacket,id:number,current?:number){
  check(valid(id)&&id!==2223&&o.solicitada===1&&
    (o.cliente_id===null||Number(o.cliente_id)===id),'ACCOUNT',403);
  const prospect=Number(o.prospecto_id);
  const previous=await rows(cx,
    'SELECT id FROM pedido_preliminar WHERE prospecto_id=? OR (cliente_id=? AND id<>?) LIMIT 1 FOR UPDATE',
    [prospect,id,current??0]);
  check(!previous.length,'LEGACY',409);
  const clients=await rows(cx,
    'SELECT id,prospecto_id,vendedor_id,habilitado FROM clientes WHERE id=? OR prospecto_id=? FOR SHARE',
    [id,prospect]);
  const client=clients[0];
  const seller=await verifiedArmSeller(cx);
  check(clients.length===1&&Number(client.id)===id&&client.habilitado===1&&client.vendedor_id===seller&&
    Number(client.prospecto_id)===prospect,'ACCOUNT',403);
  check(!(await rows(cx,'SELECT id FROM pedidos WHERE cliente_id=? LIMIT 1 FOR SHARE',[id])).length,'ACCOUNT',403);
  const approvals=await rows(cx,
    'SELECT referencia,vence,vendedor_tecnico_id FROM arm_altas_verificadas WHERE prospecto_id=? AND comercio=? AND titular=? '+
    'AND cliente_id=? AND administracion=1 AND ventas=1 AND identidad=1 FOR SHARE',
    [prospect,o.comercio,o.titular,id]);
  const a=approvals[0];
  check(approvals.length===1&&a.vendedor_tecnico_id===seller&&ref32(a.referencia)&&valid(Number(a.vence))&&Number(a.vence)>Date.now()&&
    (o.cliente_id===null||o.alta_ref===a.referencia),'ACCOUNT',403);
  return a.referencia;
}

export async function bindOpportunity(cx:DB,series:string,subject:string,accountId:number){
  await guard(cx,series,subject);
  const o=await locked(cx,series,subject);
  check(o,'ACCOUNT',403);
  const reference=await validate(cx,o,accountId,o.pedido_id===null?undefined:Number(o.pedido_id));
  if(o.cliente_id===null)await cx.execute(
    'UPDATE arm_oportunidades SET cliente_id=?,alta_ref=? WHERE serie=? AND cliente_id IS NULL',
    [accountId,reference,series]);
  return status(cx,series);
}

export async function requireOpportunity(cx:DB,series:string,subject:string,accountId:number){
  await guard(cx,series,subject);
  const o=await locked(cx,series,subject);
  check(o&&Number(o.cliente_id)===accountId,'ACCOUNT',403);
  check(o.pedido_id===null,'USED',409);
  await validate(cx,o,accountId);
  return status(cx,series);
}

// Misma transacción que el preliminar y el acuse. La identidad sale del
// borrador bloqueado, nunca del navegador. Un segundo pedido no puede reemplazarlo.
export async function orderOpportunity(cx:DB,series:string,subject:string,accountId:number,orderId:number){
  await guard(cx,series,subject);
  check(valid(orderId));
  const o=await locked(cx,series,subject);
  check(o&&Number(o.cliente_id)===accountId,'ACCOUNT',403);
  check(o.pedido_id===null||Number(o.pedido_id)===orderId,'USED',409);
  await validate(cx,o,accountId,orderId);
  const seller=await verifiedArmSeller(cx);
  const linked=await rows(cx,
    'SELECT id,vendedor_id FROM pedido_preliminar WHERE id=? AND cliente_id=? '+
    'AND prospecto_id IS NULL FOR SHARE',[orderId,accountId]);
  check(linked.length===1&&linked[0].vendedor_id===seller,'CHECK',409);
  if(o.pedido_id===null){
    await cx.execute('UPDATE arm_oportunidades SET pedido_id=? WHERE serie=?',[orderId,series]);
    await cx.execute('INSERT INTO arm_cierres (pedido_id,cliente_id,prospecto_id,vendedor_tecnico_id,captador,canal,origen,origen_ref,alta_ref) '+
      'VALUES(?,?,?,?,?,?,?,?,?)',[orderId,accountId,o.prospecto_id,seller,CAPTOR,o.canal,o.origen,o.origen_ref,o.alta_ref]);
  }
  const recorded=await rows(cx,'SELECT vendedor_tecnico_id,captador FROM arm_cierres WHERE pedido_id=? AND cliente_id=? FOR SHARE',[orderId,accountId]);
  check(recorded.length===1&&recorded[0].captador===CAPTOR&&recorded[0].vendedor_tecnico_id===seller,'CHECK',409);
  return status(cx,series);
}
