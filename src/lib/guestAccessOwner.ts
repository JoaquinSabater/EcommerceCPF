// Un alta de invitado produce una operación. El navegador nunca elige el cliente ni el pedido.
import type {PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {accessDigest,accessIdentity} from './guestAccess';
import {requireGuestLab} from './guestCatalog';
import {guestStage,requirePending} from './guestPending';
import {valid,ref64} from './waDraft';

type CX=PoolConnection;
async function guard(cx:CX){
  requirePending();
  if(process.env.GUEST_NOTICES_V163!=='1')throw Error('Acceso inactivo');
  await requireGuestLab(cx);
}

// Ejecutar dentro de una transacción. No se cambia una clave previa ni se vincula
// una cuenta existente por coincidencia de contacto.
export async function activateAccess(cx:CX,cuit:string,token:string,hash:string){
  await guard(cx);
  if(!ref64(token)||!/^\d{11}$/.test(cuit)||!/^\$2[aby]\$12\$[./a-zA-Z0-9]{53}$/.test(hash))return false;
  const digest=accessDigest(token);
  const [owners]=await cx.execute<RowDataPacket[]>(`SELECT c.id,s.pedido_id ${accessIdentity}
    JOIN arm_acceso_163 x ON x.pedido_id=s.pedido_id AND x.cliente_id=c.id
    WHERE c.cuit_dni=? AND x.huella=? AND x.activado IS NULL AND v.estado='aprobado'
    AND NOT EXISTS (SELECT 1 FROM clientes_auth a WHERE a.cliente_id=c.id)
    AND (SELECT COUNT(*) FROM clientes u WHERE u.cuit_dni=c.cuit_dni)=1 FOR UPDATE`,[cuit,digest]);
  if(owners.length!==1||!valid(owners[0].id))return false;
  const {id,pedido_id}=owners[0];
  const [created]=await cx.execute<ResultSetHeader>(
    'INSERT INTO clientes_auth (cliente_id,password_hash,email_verified) VALUES (?,?,1)',[id,hash]);
  if(!valid(created.insertId))throw Error('Alta incompleta');
  const [used]=await cx.execute<ResultSetHeader>(`UPDATE arm_acceso_163 SET activado=CURRENT_TIMESTAMP(3),cuenta=?
    WHERE pedido_id=? AND cliente_id=? AND huella=? AND activado IS NULL AND vence>?`,
    [created.insertId,pedido_id,id,digest,Date.now()]);
  if(used.affectedRows!==1)throw Error('Acceso vencido');
  return true;
}

export async function readOwnerOrder(cx:CX,cuit:string,verify:(hash:string|null)=>Promise<boolean>){
  await guard(cx);
  if(!/^\d{11}$/.test(cuit))return null;
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT s.pedido_id,s.intento,s.total_centavos,a.password_hash
    ${accessIdentity}
    JOIN arm_acceso_163 x ON x.pedido_id=s.pedido_id AND x.cliente_id=c.id
    JOIN clientes_auth a ON a.cliente_id=c.id AND a.id=x.cuenta AND a.email_verified=1
    WHERE c.cuit_dni=? AND x.activado IS NOT NULL AND a.password_hash IS NOT NULL
      AND v.estado NOT IN ('revocada','rechazada','observada')
      AND (SELECT COUNT(*) FROM clientes u WHERE u.cuit_dni=c.cuit_dni)=1
      AND (SELECT COUNT(*) FROM clientes_auth q WHERE q.cliente_id=c.id)=1 FOR SHARE`,[cuit]);
  const row=rows.length===1?rows[0]:null;
  if(!await verify(row?.password_hash??null)||!row||!valid(row.pedido_id)||!valid(Number(row.total_centavos)))return null;
  const stage=await guestStage(cx,row.pedido_id,row.intento);
  if(stage.stage==='pending'||stage.stage==='review')return {stage:'review'};
  const [lines]=await cx.execute<RowDataPacket[]>(`SELECT l.articulo_codigo_interno sku,l.cantidad_solicitada quantity,
      CASE WHEN m.id IS NOT NULL THEN 'shipped' WHEN d.id IS NOT NULL THEN 'processed' ELSE 'pending' END progress
    FROM pedido_preliminar_detalle l
    JOIN arm_solicitudes s ON s.pedido_id=l.pedido_preliminar_id
    LEFT JOIN pedidos d ON d.id=l.pedido_id AND d.cliente_id=s.cliente_id AND d.vendedor_id=s.vendedor_id
    LEFT JOIN remitos m ON m.id=d.remito_id AND m.pedido_id=d.id AND m.cliente_id=s.cliente_id AND m.estado='despachado'
    WHERE l.pedido_preliminar_id=? ORDER BY l.id`,[row.pedido_id]);
  if(lines.length!==stage.totalLines||lines.filter(l=>l.progress!=='pending').length!==stage.convertedLines)
    return {stage:'review'};
  return {receipt:row.pedido_id,original:Number(row.total_centavos),...stage,lines,
    shipped:lines.every(l=>l.progress==='shipped')};
}
