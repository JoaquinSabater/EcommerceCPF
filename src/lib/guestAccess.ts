// 1.6.3 · El emisor de avisos llama a esta función tras verificar al destinatario.
// Módulo de servidor sin dependencias de Next. No registra el enlace ni el destinatario.
import {createHmac,createHash} from 'node:crypto';
import type {PoolConnection,RowDataPacket} from 'mysql2/promise';

export const accessDigest=(value:string)=>createHash('sha256').update(value).digest('hex');
const positive=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0;
export const accessIdentity=`
  FROM arm_solicitudes s
  JOIN clientes c ON c.id=s.cliente_id AND c.habilitado=1
    AND c.id<>2223 AND c.razon_social<>'Administrador' AND c.prospecto_id=s.crm_id
    AND BINARY c.email=BINARY JSON_UNQUOTE(JSON_EXTRACT(s.ficha_original,'$.email'))
    AND BINARY c.cuit_dni=BINARY JSON_UNQUOTE(JSON_EXTRACT(s.ficha_original,'$.cuit'))
  JOIN pedido_preliminar p ON p.id=s.pedido_id AND p.cliente_id=c.id AND p.vendedor_id=s.vendedor_id
  JOIN arm_pendientes v ON v.pedido_id=s.pedido_id AND v.cliente_id=c.id`;

export async function issueGuestAccess(cx:PoolConnection,order:number,delivery:string):Promise<string|null>{
  if(process.env.GUEST_NOTICES_V163!=='1'||!positive(order)||typeof delivery!=='string'||
     !delivery.trim()||delivery.length>256)return null;
  const key=process.env.GUEST_ACCESS_KEY_V163;
  if(!key||!/^[a-f0-9]{64}$/.test(key))throw Error('Falta configurar el acceso de ensayo');
  const [db]=await cx.execute<RowDataPacket[]>('SELECT DATABASE() db, @@global.skip_networking offline');
  if(db.length!==1||Number(db[0].offline)!==1||!/^(cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(db[0].db))
    throw Error('Se requiere una base aislada');
  const [owners]=await cx.execute<RowDataPacket[]>(`SELECT c.id,s.huella ${accessIdentity}
    WHERE s.pedido_id=? AND v.estado='aprobado' AND NOT EXISTS
      (SELECT 1 FROM clientes_auth a WHERE a.cliente_id=c.id) FOR UPDATE`,[order]);
  if(owners.length!==1||!positive(owners[0].id))return null;
  const customer=owners[0].id;
  const [rows]=await cx.execute<RowDataPacket[]>('SELECT cliente_id,envio,huella,vence,activado FROM arm_acceso_163 WHERE pedido_id=? FOR UPDATE',[order]);
  const prior=rows[0],shipment=accessDigest(delivery),now=Date.now();
  // Un reintento de entrega recupera el mismo enlace sin ampliar su vencimiento.
  // La reemisión con una nueva referencia invalida el enlace previo.
  if(prior&&(prior.activado!==null||prior.cliente_id!==customer))return null;
  const retry=prior?.envio===shipment;
  const until=retry?Number(prior.vence):now+30*60*1000;
  if(!positive(until)||until<=now)return null;
  const value=createHmac('sha256',Buffer.from(key,'hex'))
    .update(JSON.stringify(['access/163',shipment,order,customer,owners[0].huella,until])).digest('hex');
  const digest=accessDigest(value);
  if(retry){
    if(prior.huella!==digest)return null;
  }else if(prior){
    await cx.execute('UPDATE arm_acceso_163 SET envio=?,huella=?,vence=? WHERE pedido_id=? AND activado IS NULL',
      [shipment,digest,until,order]);
  }else{
    await cx.execute('INSERT INTO arm_acceso_163 (pedido_id,cliente_id,envio,huella,vence) VALUES(?,?,?,?,?)',
      [order,customer,shipment,digest,until]);
  }
  return '/invitado/activar#alta='+value;
}
