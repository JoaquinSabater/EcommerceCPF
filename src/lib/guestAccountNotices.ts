// 1.6.5 · Servidor de ensayo. Sin transporte, datos de contacto ni canales implícitos.
import {randomUUID} from 'node:crypto';
import type {Pool,PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {requireGuestLab} from './guestCatalog';

type CX=Pick<PoolConnection,'execute'>;
type Recipient='cliente'|'vendedor';
type Notice=Readonly<{order:number;role:Recipient;recipientId:number;deliveryId:string;text:string}>;
// El adaptador debe resolver el contacto autorizado en el ERP y validar titularidad
// antes de aceptar. El mismo deliveryId debe ser idempotente en el canal de prueba.
type Accept=(notice:Notice)=>Promise<'accepted'|'no_channel'|'unknown'>;

async function owner(cx:CX,order:number,customer:number){
  if(![order,customer].every(x=>Number.isSafeInteger(x)&&x>0))return null;
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT p.vendedor_id, ca.id AS auth_id
    FROM pedido_preliminar p JOIN clientes c ON c.id=p.cliente_id AND c.vendedor_id=p.vendedor_id
    JOIN vendedores v ON v.id=p.vendedor_id
    JOIN clientes_auth ca ON ca.cliente_id=c.id
    JOIN carrito_invitado_acuses a ON a.pedido_id=p.id AND a.cliente_id=c.id
    WHERE p.id=? AND c.id=? AND c.habilitado=1 AND c.id<>2223
      AND COALESCE(c.razon_social,'')<>'Administrador' AND p.prospecto_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM carrito_invitado_tecnico t WHERE t.vendedor_id=v.id)
      AND EXISTS (SELECT 1 FROM pedido_preliminar_detalle d WHERE d.pedido_preliminar_id=p.id)
    LIMIT 2 FOR SHARE`,[order,customer]);
  if(rows.length!==1)return null;
  const seller=Number(rows[0].vendedor_id),auth=Number(rows[0].auth_id);
  return [seller,auth].every(x=>Number.isSafeInteger(x)&&x>0)?{seller,auth}:null;
}

// Sólo desde el primer guardado del acuse, antes de COMMIT, en el mismo pedido.
export async function queueAccountNotices(cx:CX,order:number,customer:number){
  if(process.env.GUEST_ACCOUNT_V165!=='1')return;
  await requireGuestLab(cx);
  const pair=await owner(cx,order,customer);
  if(!pair)throw Error('No se pudo conciliar el pedido con la cuenta y el vendedor');
  const ids=[order,customer,pair.seller,pair.auth];
  const [result]=await cx.execute<ResultSetHeader>(`INSERT INTO carrito_cuenta_avisos
    (pedido_id,cliente_id,vendedor_id,auth_id,destinatario,entrega)
    VALUES (?,?,?,?,'cliente',?),(?,?,?,?,'vendedor',?)`,[...ids,randomUUID(),...ids,randomUUID()]);
  if(result.affectedRows!==2)throw Error('Registro de avisos incompleto');
}

async function claim(cx:CX,id:number):Promise<Notice|null>{
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT pedido_id,cliente_id,vendedor_id,auth_id,destinatario,entrega
    FROM carrito_cuenta_avisos WHERE id=? AND estado='pending' FOR UPDATE`,[id]);
  if(!rows.length)return null;
  const row=rows[0],order=Number(row.pedido_id),customer=Number(row.cliente_id);
  const pair=await owner(cx,order,customer);
  const role:Recipient=row.destinatario;
  if(!pair||pair.seller!==Number(row.vendedor_id)||pair.auth!==Number(row.auth_id)||
     (role!=='cliente'&&role!=='vendedor')){
    await cx.execute("UPDATE carrito_cuenta_avisos SET estado='review',motivo='identidad' WHERE id=?",[id]);
    return null;
  }
  await cx.execute("UPDATE carrito_cuenta_avisos SET estado='sending' WHERE id=?",[id]);
  const text=role==='cliente'
    ? `Recibimos tu pedido preliminar N.º ${order}. Queda sujeto a revisión de disponibilidad y condiciones.`
    : `Ingresó el pedido preliminar N.º ${order} de tu cartera. Revisalo en el ERP.`;
  return Object.freeze({order,role,recipientId:role==='cliente'?customer:pair.seller,deliveryId:row.entrega,text});
}

// Prueba manual. No hay tarea programada. Una entrega incierta requiere conciliación.
export async function dispatchAccountNotice(pool:Pool,id:number,accept:Accept){
  if(process.env.GUEST_ACCOUNT_V165!=='1'||!Number.isSafeInteger(id)||id<1)return false;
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
