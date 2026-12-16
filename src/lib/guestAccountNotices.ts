// 1.6.6 · Servidor de ensayo. Sin transporte, datos de contacto ni canales implícitos.
import {randomUUID} from 'node:crypto';
import type {Pool,PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';
import {verifiedArmSeller,accountEnabled} from './armMode';

type CX=Pick<PoolConnection,'execute'>;
// Ventas es una función a resolver por el ERP, nunca el ID del vendedor técnico.
type Recipient={role:'cliente'|'vendedor';recipientId:number}|{role:'ventas';recipientId:null};
type Notice=Readonly<{order:number;deliveryId:string;text:string}&Recipient>;
// El adaptador debe resolver el contacto autorizado en el ERP y validar titularidad
// antes de aceptar. El mismo deliveryId debe ser idempotente en el canal de prueba.
type Accept=(notice:Notice)=>Promise<'accepted'|'no_channel'|'unknown'>;

async function owner(cx:CX,order:number,customer:number){
  if(![order,customer].every(x=>Number.isSafeInteger(x)&&x>0))return null;
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT p.vendedor_id, ca.id AS auth_id, a.tecnico
    FROM pedido_preliminar p JOIN clientes c ON c.id=p.cliente_id AND c.vendedor_id=p.vendedor_id
    JOIN vendedores v ON v.id=p.vendedor_id
    JOIN clientes_auth ca ON ca.cliente_id=c.id
    JOIN carrito_recompra_acuses a ON a.pedido_id=p.id AND a.cliente_id=c.id
      AND a.vendedor_id=v.id AND a.auth_id=ca.id
    JOIN carrito_invitado_habilitacion h ON h.cliente_id=c.id AND h.vendedor_id=v.id
      AND h.auth_id=ca.id AND h.tecnico=a.tecnico
    WHERE p.id=? AND c.id=? AND c.habilitado=1 AND c.id<>2223
      AND COALESCE(c.razon_social,'')<>'Administrador' AND p.prospecto_id IS NULL
      AND h.alta_verificada=1 AND h.condiciones_verificadas=1
      AND (h.recompra_verificada=1 OR (h.recompra_verificada=0 AND a.tecnico=0))
      AND EXISTS (SELECT 1 FROM pedido_preliminar_detalle d WHERE d.pedido_preliminar_id=p.id)
    LIMIT 2 FOR SHARE`,[order,customer]);
  if(rows.length!==1)return null;
  const seller=Number(rows[0].vendedor_id),auth=Number(rows[0].auth_id),technical=rows[0].tecnico;
  if(![seller,auth].every(x=>Number.isSafeInteger(x)&&x>0)||![0,1].includes(technical))return null;
  if(technical===1){
    try{
      if(await verifiedArmSeller(cx)!==seller)return null;
    }catch(err){
      if((err as {code?:string})?.code==='ACCOUNT')return null;
      throw err;
    }
  }else if(String(seller)===process.env.GUEST_ARM_SELLER_ID_V157)return null;
  return {seller,auth,internal:technical===1?'ventas' as const:'vendedor' as const};
}

// Sólo desde el primer guardado del acuse, antes de COMMIT, en el mismo pedido.
export async function queueAccountNotices(cx:CX,order:number,customer:number){
  if(!accountEnabled())return;
  await requireGuestLab(cx);
  const pair=await owner(cx,order,customer);
  if(!pair)throw Error('No se pudo conciliar el pedido con la cuenta y el vendedor');
  const ids=[order,customer,pair.seller,pair.auth];
  const [result]=await cx.execute<ResultSetHeader>(`INSERT INTO carrito_cuenta_avisos
    (pedido_id,cliente_id,vendedor_id,auth_id,destinatario,entrega)
    VALUES (?,?,?,?,'cliente',?),(?,?,?,?,?,?)`,[...ids,randomUUID(),...ids,pair.internal,randomUUID()]);
  if(result.affectedRows!==2)throw Error('Registro de avisos incompleto');
}

async function claim(cx:CX,id:number):Promise<Notice|null>{
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT pedido_id,cliente_id,vendedor_id,auth_id,destinatario,entrega
    FROM carrito_cuenta_avisos WHERE id=? AND estado='pending' FOR UPDATE`,[id]);
  if(!rows.length)return null;
  const row=rows[0],order=Number(row.pedido_id),customer=Number(row.cliente_id);
  const pair=await owner(cx,order,customer);
  const role:unknown=row.destinatario;
  if(!pair||pair.seller!==Number(row.vendedor_id)||pair.auth!==Number(row.auth_id)||
     (role!=='cliente'&&role!==pair.internal)){
    await cx.execute("UPDATE carrito_cuenta_avisos SET estado='review',motivo='identidad' WHERE id=?",[id]);
    return null;
  }
  await cx.execute("UPDATE carrito_cuenta_avisos SET estado='sending' WHERE id=?",[id]);
  const base={order,deliveryId:String(row.entrega)};
  if(role==='ventas')return Object.freeze({...base,role,recipientId:null,
    text:`Ingresó la recompra preliminar N.º ${order} de una cuenta con ARM. Revisala en el ERP.`});
  if(role==='cliente')return Object.freeze({...base,role,recipientId:customer,
    text:`Recibimos tu pedido preliminar N.º ${order}. Queda sujeto a revisión de disponibilidad y condiciones.`});
  return Object.freeze({...base,role:'vendedor',recipientId:pair.seller,
    text:`Ingresó el pedido preliminar N.º ${order} de tu cartera. Revisalo en el ERP.`});
}

// Prueba manual. No hay tarea programada. Una entrega incierta requiere conciliación.
export async function dispatchAccountNotice(pool:Pool,id:number,accept:Accept){
  if(!accountEnabled()||!Number.isSafeInteger(id)||id<1)return false;
  const cx=await pool.getConnection();
  let notice:Notice|null;
  try{
    await requireGuestLab(cx);
    await cx.beginTransaction();
    notice=await claim(cx,id);
    await cx.commit();
  }catch(error){await cx.rollback();throw error}
  finally{cx.release()}
  if(!notice)return false;
  let status:Awaited<ReturnType<Accept>>='unknown';
  try{status=await accept(notice)}catch{/* No registrar excepciones del proveedor. */}
  const [state,reason]=status==='accepted'?['sent',null]:
    status==='no_channel'?['skipped','canal']:['review','incierto'];
  const [result]=await pool.execute<ResultSetHeader>(`UPDATE carrito_cuenta_avisos SET estado=?,motivo=?
    WHERE id=? AND entrega=? AND estado='sending'`,[state,reason,id,notice.deliveryId]);
  if(result.affectedRows!==1)throw Error('Conciliar entrega de aviso de cuenta');
  return state==='sent';
}
