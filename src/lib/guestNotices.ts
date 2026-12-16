// 1.6.3 · Sólo en el servidor, en la base aislada. Sin transporte de red.
import {randomUUID} from 'node:crypto';
import type {Pool,PoolConnection,RowDataPacket,ResultSetHeader} from 'mysql2/promise';

type CX=PoolConnection;
type Event='receipt'|'approval'|'conversion'|'shipment';
type Kind='received'|'retained'|'partial'|'complete'|'shipped';
type Channel='email'|'whatsapp';
type Recipient={order:number;customer:number;channel:Channel;address:string};
type Delivery=Recipient & {deliveryId:string;kind:Kind;subject:string;text:string;accessPath?:string};
export type NoticeAdapter={
  // El canal comprueba identidad, permiso y plantilla aplicable para ese destino exacto.
  allowed:(recipient:Readonly<Recipient>)=>Promise<boolean>;
  issueAccess:(cx:CX,order:number,deliveryId:string)=>Promise<string|null>;
  send:(msg:Readonly<Delivery>)=>Promise<'accepted'|'not_accepted'|'unknown'>;
};
const read=async(cx:CX,q:string,args:unknown[]=[])=>(await cx.execute<RowDataPacket[]>(q,args))[0];
async function lab(cx:CX){
  if(process.env.GUEST_NOTICES_V163!=='1')throw Error('Avisos desactivados');
  const [r]=await read(cx,'SELECT DATABASE() db,@@global.skip_networking offline,@@global.event_scheduler eventsEnabled');
  if(!r||!/^(cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(r.db)||
     Number(r.offline)!==1||!['OFF','DISABLED'].includes(r.eventsEnabled))throw Error('Se requiere un ensayo aislado');
}

// El evento no elige destinatario, estado, cantidades ni texto. Se reconcilian
// renglones originales, cliente, vendedor y remitos en la transacción del ERP.
async function snapshot(cx:CX,order:number){
  const [s]=await read(cx,`SELECT s.cliente_id,s.canal,p.estado,c.habilitado,c.email,c.telefono,s.total_centavos,
      c.email=JSON_UNQUOTE(JSON_EXTRACT(s.ficha_original,'$.email')) sameEmail,
      c.telefono=JSON_UNQUOTE(JSON_EXTRACT(s.ficha_original,'$.phone')) samePhone
    FROM arm_solicitudes s JOIN arm_pendientes p ON p.pedido_id=s.pedido_id AND p.cliente_id=s.cliente_id
    JOIN clientes c ON c.id=s.cliente_id JOIN carrito_invitado_acuses a
      ON a.pedido_id=s.pedido_id AND a.cliente_id=c.id AND a.cart_id=UNHEX(s.intento) AND a.huella=UNHEX(s.huella)
    WHERE s.pedido_id=?`,[order]);
  if(!s)return null;
  const [r]=await read(cx,`SELECT COUNT(*) n,COUNT(DISTINCT l.articulo_codigo_interno) codes,
      COUNT(d.id) done,SUM(COALESCE(l.pedido_id,0)<>0) linked,COUNT(m.id) dispatched,
      SUM(ROUND(l.precio_unitario*100)*l.cantidad_solicitada) amount
    FROM pedido_preliminar_detalle l
    JOIN arm_solicitudes s ON l.pedido_preliminar_id=s.pedido_id
    LEFT JOIN arm_pedidos_definitivos f ON f.pedido_id=s.pedido_id AND f.definitivo_id=l.pedido_id
    LEFT JOIN pedidos d ON d.id=f.definitivo_id AND d.cliente_id=s.cliente_id AND d.vendedor_id=s.vendedor_id
    LEFT JOIN remitos m ON m.id=d.remito_id AND m.pedido_id=d.id AND m.cliente_id=s.cliente_id AND m.estado='despachado'
    WHERE s.pedido_id=?`,[order]);
  const n=Number(r.n),done=Number(r.done);
  if(!n||n>250||n!==Number(r.codes)||done!==Number(r.linked)||Number(r.amount)!==Number(s.total_centavos))return null;
  const approved=s.estado==='aprobado'&&s.habilitado===1;
  if(!approved&&(done>0||s.estado!=='pendiente'||s.habilitado!==0))return null;
  const kind:Kind=!approved?'received':!done?'retained':done<n?'partial':Number(r.dispatched)===n?'shipped':'complete';
  return {s,n,done,kind};
}

// Llamar antes de COMMIT. La clave única conserva la entrega de un evento repetido.
export async function enqueueNotice(cx:CX,order:number,event:Event){
  if(process.env.GUEST_NOTICES_V163!=='1')return false;
  await lab(cx);
  const live=await snapshot(cx,order);
  if(!live)throw Error('Aviso sin conciliación');
  const {kind,s,n,done}=live;
  if(event==='shipment'&&kind!=='shipped')return false;
  if((event==='receipt'&&kind!=='received')||(event==='approval'&&kind!=='retained'&&kind!=='complete')||
     (event==='conversion'&&kind!=='partial'&&kind!=='complete'))throw Error('Evento incompatible');
  for(const channel of s.canal==='whatsapp'?['email','whatsapp']:['email']){
    await cx.execute(`INSERT INTO arm_avisos (pedido_id,tipo,canal,lineas,procesadas,entrega)
      VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id`,[order,kind,channel,n,done,randomUUID()]);
  }
  return true;
}

function message(kind:Kind,done:number,n:number,first:boolean){
  switch(kind){
    case 'received':return ['Solicitud recibida','Recibimos tu solicitud. Podés cerrar el navegador. Ventas y Administración revisarán tus datos. Todavía no hay reserva de mercadería ni cobro.'];
    case 'retained':return ['Cuenta habilitada · Pedido en revisión','Aprobamos tu cuenta. El pedido sigue en revisión por una diferencia. Contactanos para revisarla sin volver a enviarlo.'];
    case 'partial':return ['Pedido parcial','Registramos '+done+' de '+n+' códigos. Quedan '+(n-done)+' pendientes. Consultá el detalle antes de volver a pedir.'];
    case 'complete':return [first?'Cuenta habilitada y pedido registrado':'Pedido registrado',(first?'Tu cuenta está habilitada. ':'')+'Registramos los '+n+' códigos de tu pedido. Podés consultar el estado en Mis pedidos.'];
    case 'shipped':return ['Pedido despachado','Se confirmó el despacho de todo tu pedido. Consultá el seguimiento en Mis pedidos.'];
  }
}

// Cada invocación trabaja una fila. Un resultado incierto nunca se repite a ciegas.
// La solicitud de origen se bloquea antes de la cola, también en los reintentos.
async function claim(cx:CX,id:number,adapter:NoticeAdapter):Promise<Delivery|null>{
  const [ref]=await read(cx,'SELECT pedido_id FROM arm_avisos WHERE id=?',[id]);
  if(!ref)return null;
  const order=ref.pedido_id;
  await read(cx,'SELECT pedido_id FROM arm_solicitudes WHERE pedido_id=? FOR UPDATE',[order]);
  const [row]=await read(cx,`SELECT * FROM arm_avisos WHERE id=? AND estado='pending'
    AND proximo<=CURRENT_TIMESTAMP(3) FOR UPDATE`,[id]);
  if(!row)return null;
  const channel:Channel=row.canal;
  const history=await read(cx,`SELECT estado,tipo,acceso FROM arm_avisos WHERE pedido_id=? AND canal=? AND id<?
    AND estado IN ('sending','sent')`,[order,channel,id]);
  if(history.some(m=>m.estado==='sending'))return null;
  async function stop(reason:'inconsistent'|'channel'|'obsolete'){
    await cx.execute("UPDATE arm_avisos SET estado=?,motivo=? WHERE id=?",[reason==='inconsistent'?'review':'skipped',reason,id]);
    return null;
  }
  const live=await snapshot(cx,order);
  if(!live)return stop('inconsistent');
  const {kind,s,n,done}=live;
  if(row.tipo!==kind||row.lineas!==n||row.procesadas!==done)return stop('obsolete');
  if(channel==='email'?!s.sameEmail:(!s.samePhone||s.canal!=='whatsapp'))return stop('inconsistent');
  const recipient={order,customer:s.cliente_id,channel,address:channel==='email'?s.email:s.telefono};
  if(!recipient.address||await adapter.allowed(Object.freeze(recipient))!==true)return stop('channel');
  const first=kind!=='received'&&!history.some(m=>m.tipo!=='received');
  const deliveryId=row.entrega;
  let accessPath:string|undefined;
  if(first&&channel==='email'){
    const path=await adapter.issueAccess(cx,order,deliveryId);
    if(path!==null){
      if(!/^\/invitado\/activar#[A-Za-z0-9_.=~-]+$/.test(path))throw Error('Ruta de activación inválida');
      accessPath=path;
    }
  }
  await cx.execute(`UPDATE arm_avisos SET estado='sending',motivo=NULL,intentos=intentos+1,acceso=? WHERE id=?`,
    [accessPath?1:0,id]);
  const [subject,text]=message(kind,done,n,first);
  return {...recipient,deliveryId,kind,subject,text,...(accessPath?{accessPath}:{})};
}

export async function dispatchNotice(pool:Pool,id:number,adapter:NoticeAdapter){
  const cx=await pool.getConnection();
  let msg:Delivery|null;
  try{
    await lab(cx);
    await cx.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await cx.beginTransaction();
    msg=await claim(cx,id,adapter);
    await cx.commit();
  }catch(error){await cx.rollback();throw error}
  finally{cx.release()}
  if(!msg)return false;
  // La red nunca está dentro de la operación de compra, de ERP o del bloqueo de la cola.
  let answer:Awaited<ReturnType<NoticeAdapter['send']>>='unknown';
  try{answer=await adapter.send(Object.freeze(msg))}catch{/* No guardar excepciones del proveedor. */}
  const [result]=await pool.execute<ResultSetHeader>(`UPDATE arm_avisos SET
    estado=CASE WHEN ?='accepted' THEN 'sent' WHEN ?='not_accepted' AND intentos<3 THEN 'pending' ELSE 'review' END,
    motivo=CASE WHEN ?='accepted' THEN NULL WHEN ?='not_accepted' THEN IF(intentos<3,'retry','exhausted') ELSE 'uncertain' END,
    proximo=TIMESTAMPADD(MINUTE,intentos,CURRENT_TIMESTAMP(3)) WHERE id=? AND entrega=? AND estado='sending'`,
    [answer,answer,answer,answer,id,msg.deliveryId]);
  if(result.affectedRows!==1)throw Error('Revisar constancia de entrega');
  return answer==='accepted';
}
