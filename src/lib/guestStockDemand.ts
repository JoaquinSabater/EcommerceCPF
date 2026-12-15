// Módulo interno. El llamador ya verificó lista, stock y habilitación de ensayo.
// La clave es un HMAC de la intención, jamás un teléfono, correo o CUIT.
import type {PoolConnection as CX,RowDataPacket} from 'mysql2/promise';
import {check} from './waDraft';

async function lock(cx:CX,key:string){
  // Serializar consultas y decisiones de un mismo carrito, también si queda vacío.
  await cx.execute('INSERT INTO carrito_intencion_162(clave) VALUES(UNHEX(?)) ON DUPLICATE KEY UPDATE clave=clave',[key]);
  const [rows]=await cx.execute<RowDataPacket[]>(
    'SELECT preliminar FROM carrito_intencion_162 WHERE clave=UNHEX(?) FOR UPDATE',[key]);
  check(rows.length===1,'CHECK',409);
  return rows[0].preliminar;
}

export async function recordShortages(cx:CX,key:string,lines:{sku:string;requested:number;offered:number}[]){
  if(await lock(cx,key)!==null)return;
  // Un registro por código. La primera cantidad requerida fija la base. Solo
  // actualizar la oferta ante una nueva consulta sobre esa cantidad o menor stock
  // al volver a pedir lo ofrecido. No sumar reintentos ni bajas voluntarias.
  await cx.execute(`INSERT INTO carrito_demanda_162(clave,sku,solicitada,ofrecida)
      SELECT UNHEX(?),x.sku,x.q,x.a FROM JSON_TABLE(?, '$[*]' COLUMNS(
        sku VARCHAR(30) PATH '$.sku',q INT PATH '$.requested',a INT PATH '$.offered')) x
      ON DUPLICATE KEY UPDATE ofrecida=CASE
        WHEN x.q=solicitada AND aceptada IS NULL THEN x.a
        WHEN x.q>=ofrecida AND x.a<ofrecida THEN x.a ELSE ofrecida END`,
    [key,JSON.stringify(lines.map(({sku,requested,offered})=>({sku,requested,offered})))]);
}

export async function saveDecision(cx:CX,key:string,lines:{sku:string;cantidad:number}[],orderId?:number){
  const linked=await lock(cx,key);
  check(linked===null||linked===orderId,'USED',409);
  if(orderId){
    // En la transacción del acuse cotejar cada cantidad con su propio preliminar.
    const [saved]=await cx.execute<RowDataPacket[]>(
      'SELECT articulo_codigo_interno sku,cantidad_solicitada cantidad FROM pedido_preliminar_detalle '+
      'WHERE pedido_preliminar_id=? FOR SHARE',[orderId]);
    const expected=new Map(lines.map(p=>[p.sku,p.cantidad]));
    check(saved.length===lines.length&&new Set(saved.map(p=>p.sku)).size===lines.length&&
      saved.every(p=>expected.get(p.sku)===Number(p.cantidad)),'CHECK',409);
    if(linked!==null)return;
    await cx.execute('UPDATE carrito_intencion_162 SET preliminar=? WHERE clave=UNHEX(?)',[orderId,key]);
    // Incluir las demás líneas al cerrar. Si se sumó otra referencia no se
    // borra el faltante del artículo original ni se atribuye al sustituto.
    await cx.execute(`INSERT INTO carrito_demanda_162(clave,sku,solicitada,ofrecida)
      SELECT UNHEX(?),articulo_codigo_interno,cantidad_solicitada,cantidad_solicitada
        FROM pedido_preliminar_detalle WHERE pedido_preliminar_id=?
      ON DUPLICATE KEY UPDATE solicitada=solicitada`,[key,orderId]);
  }
  await cx.execute(`UPDATE carrito_demanda_162 d
    LEFT JOIN JSON_TABLE(?, '$[*]' COLUMNS(sku VARCHAR(30) PATH '$.sku',q INT PATH '$.cantidad')) x ON x.sku=d.sku
    SET d.aceptada=COALESCE(x.q,0) WHERE d.clave=UNHEX(?)`,
    [JSON.stringify(lines.map(({sku,cantidad})=>({sku,cantidad}))),key]);
}
