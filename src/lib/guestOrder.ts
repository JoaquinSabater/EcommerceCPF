import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import type {Pool, RowDataPacket, ResultSetHeader} from 'mysql2/promise';
import type {DraftReceipt} from './cartCheckout';
import {createCartReader} from './cartStore';
import {resolveCartDraft} from './resolveCartDraft';
import {activeList,guestIdentity,isGuestSku,requireGuestLab} from './guestCatalog';
import {crearPedidoPreliminar} from '@/data/data';

type Selection = {cartId:string; items:{sku:string;cantidad:number}[]};
type Ticket = {proof:string;expires:number};
type ReadDB = Pick<Pool,'execute'>;
export type Policy = {key:Buffer;first:number;repeat:number};
type Issue = 'INVALID'|'ACCOUNT'|'CHANGED'|'MINIMUM'|'EXPIRED'|'CHECK'|'USED';
export class GuestIssue extends Error {
  constructor(readonly code:Issue, readonly sku?:string){ super(code); }
}
const valid = (n:unknown):n is number => Number.isSafeInteger(n) && Number(n)>0;
function record(x:unknown, names:string[]):x is Record<string,unknown>{
  return !!x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===names.length &&
    names.every(n=>Object.hasOwn(x,n));
}
function input(body:unknown, checkout:boolean):Selection {
  const fields=['cartId','items'];
  if(checkout) fields.push('proof','expires');
  if(!record(body,fields) || typeof body.cartId!=='string' || !/^[0-9a-f]{32}$/.test(body.cartId)
    || !Array.isArray(body.items) || !body.items.length || body.items.length>250) throw new GuestIssue('INVALID');
  const seen=new Set<string>();
  const items=body.items.map(row=>{
    if(!record(row,['sku','cantidad']) || !isGuestSku(row.sku) || seen.has(row.sku)
       || !valid(row.cantidad) || row.cantidad>9999) throw new GuestIssue('INVALID');
    seen.add(row.sku);
    return {sku:row.sku,cantidad:row.cantidad};
  });
  return {cartId:body.cartId,items};
}
function sign(policy:Policy,id:number,cartId:string,quote:unknown) {
  return createHmac('sha256',policy.key).update(JSON.stringify(['guest/v1',id,cartId,quote])).digest();
}
async function quote(db:ReadDB,id:number,selection:Selection,policy:Policy,expires:number,lock=false){
  if(lock){
    // Antes de abrir la primera lectura consistente. Las subconsultas de la vista
    // por sí solas no protegen ni duplicados de identidad ni cambios de remito.
    await db.execute('SELECT revision FROM carrito_invitado_revision WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT revision FROM carrito_invitado_dictamen WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT 1 FROM clientes_auth WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT 1 FROM vendedores v JOIN clientes c ON c.vendedor_id=v.id WHERE c.id=? FOR SHARE',[id]);
    await db.execute("SELECT 1 FROM remitos WHERE cliente_id=? AND tipo_remito='normal' FOR SHARE",[id]);
    await db.execute('SELECT 1 FROM pedidos p JOIN carrito_invitado_dictamen d ON d.remito_id=p.remito_id AND d.cliente_id=p.cliente_id WHERE d.cliente_id=? FOR SHARE',[id]);
  }
  const reader=createCartReader(db);
  const account=await reader.loadAccount(id);
  if(!account) throw new GuestIssue('ACCOUNT');
  const list=await activeList(db,lock);
  // La aplicación recibe decisiones comerciales ya verificadas en el ERP.
  // La existencia de un remito o de una cuenta no sustituye esas validaciones.
  const [status]=await db.execute<RowDataPacket[]>(
    'SELECT alta_verificada, recompra_verificada, condiciones_verificadas, revision, referencia, vence, auth_id, vendedor_id '+
    'FROM carrito_invitado_habilitacion WHERE cliente_id=? LIMIT 2'+(lock?' FOR SHARE':''),[id]);
  if(status.length!==1 || status[0].alta_verificada!==1) throw new GuestIssue('ACCOUNT');
  const flags=status[0];
  if(!valid(Number(flags.revision)) || !valid(Number(flags.vence)) || !valid(Number(flags.auth_id)) ||
     !valid(Number(flags.vendedor_id)) || typeof flags.referencia!=='string' || flags.referencia.length<8 ||
     flags.condiciones_verificadas!==1 || ![0,1].includes(flags.recompra_verificada)) throw new GuestIssue('CHECK');
  const minimumCents=flags.recompra_verificada===1?policy.repeat:policy.first;
  if(!Number.isSafeInteger(minimumCents)||minimumCents<0) throw new GuestIssue('CHECK');
  const lines=[];
  const identities: number[][]=[];
  let totalCents=0;
  for(let pos=0;pos<selection.items.length;pos+=20) {
    const chunk=selection.items.slice(pos,pos+20);
    try {
      const catalog=await reader.loadCatalog(account,chunk.map(l=>l.sku),true);
      const items=chunk.map((l,i)=>{
        const row=catalog[i];
        if(l.cantidad>row.stock_real || (row.de_a_10 && l.cantidad%10!==0)) throw new GuestIssue('CHANGED',l.sku);
        const unitCents=Math.round(row.precio_venta*100);
        const ref=list.prices.get(l.sku);
        if(!ref || ref.cents!==unitCents || ref.step!==(row.de_a_10?10:1)) throw new GuestIssue('CHANGED',l.sku);
        return {...l,unitCents};
      });
      const checked=resolveCartDraft({active:true,recipient:account.subject,expiresAtMs:expires,items},account,catalog,Date.now());
      for(const [i,line] of checked.items.entries()) {
        const product=checked.articulos[i], variant=catalog[i];
        const identity=guestIdentity(product.item_nombre,variant.marca_nombre,product.modelo,variant.subcategoria_nombre);
        if(!identity || variant.codigo_interno!==line.sku || !valid(variant.marca_id)) throw new GuestIssue('CHECK');
        identities.push([product.item_id,variant.marca_id,product.subcategoria_id]);
        const cents=items[i].unitCents;
        const subtotal=cents*line.cantidad;
        totalCents+=subtotal;
        if(!valid(totalCents)) throw new GuestIssue('INVALID');
        lines.push({...line,...identity,step:product.de_a_10?10:1,cents,subtotal});
      }
    } catch(e) {
      if(e instanceof GuestIssue) throw e;
      if(e instanceof Error && e.message==='Selección no disponible') throw new GuestIssue('CHECK');
      throw e;
    }
  }
  const until=Math.min(list.until,Number(flags.vence),expires);
  if(Date.now()>=until) throw new GuestIssue('EXPIRED');
  // Vincular la conformidad a la decisión y lista exactas, sin exponer datos internos al visitante.
  const binding=[list.tag,identities,flags.revision,flags.referencia,flags.auth_id,flags.vendedor_id,flags.recompra_verificada];
  return {lines,totalCents,minimumCents,expires:until,binding};
}
export async function reviewGuest(db:ReadDB,id:number,body:unknown,policy:Policy){
  const selection=input(body,false);
  if(!valid(id)) throw new GuestIssue('ACCOUNT');
  await requireGuestLab(db);
  if(!await createCartReader(db).loadAccount(id)) throw new GuestIssue('ACCOUNT');
  const [prior]=await db.execute<RowDataPacket[]>(
    'SELECT cliente_id,pedido_id FROM carrito_invitado_acuses WHERE cart_id=UNHEX(?)',[selection.cartId]);
  if(prior.length){
    if(Number(prior[0].cliente_id)!==id||!valid(Number(prior[0].pedido_id)))throw new GuestIssue('USED');
    return {recovered:true,orderId:Number(prior[0].pedido_id)};
  }
  const result=await quote(db,id,selection,policy,Date.now()+900000);
  const {lines,totalCents,minimumCents,expires}=result;
  return {lines,totalCents,minimumCents,expires,proof:sign(policy,id,selection.cartId,result).toString('hex')};
}
type Guard = (cx:ReadDB)=>Promise<void>;
function orderReceipt(id:number,selection:Selection,ticket:Ticket,guard?:Guard):DraftReceipt {
  const digest=createHash('sha256').update(JSON.stringify([id,selection,ticket])).digest('hex');
  let repeated=false;
  return {
    get repeated(){return repeated},
    async find(cx){
      await requireGuestLab(cx);
      // Si el pedido viene de WhatsApp, bloquear la revisión en esta misma transacción.
      if(guard) await guard(cx);
      const [clients]=await cx.execute<RowDataPacket[]>(
        "SELECT id FROM clientes WHERE id=? AND habilitado=1 AND id<>2223 AND COALESCE(razon_social,'')<>'Administrador' FOR UPDATE",[id]);
      if(clients.length!==1) throw new GuestIssue('ACCOUNT');
      await cx.execute('INSERT INTO carrito_invitado_acuses (cart_id,cliente_id,huella) VALUES (UNHEX(?),?,UNHEX(?)) ON DUPLICATE KEY UPDATE cart_id=cart_id',[selection.cartId,id,digest]);
      const [rows]=await cx.execute<RowDataPacket[]>(
        'SELECT cliente_id,LOWER(HEX(huella)) AS huella,pedido_id FROM carrito_invitado_acuses WHERE cart_id=UNHEX(?) FOR UPDATE',[selection.cartId]);
      const row=rows[0];
      if(!row || row.huella!==digest || Number(row.cliente_id)!==id) throw new GuestIssue('USED');
      if(row.pedido_id===null) return null;
      if(!valid(Number(row.pedido_id))) throw new GuestIssue('CHECK');
      repeated=true;
      return Number(row.pedido_id);
    },
    async save(cx,orderId){
      const [res]=await cx.execute<ResultSetHeader>('UPDATE carrito_invitado_acuses SET pedido_id=? WHERE cart_id=UNHEX(?) AND cliente_id=? AND huella=UNHEX(?) AND pedido_id IS NULL',[orderId,selection.cartId,id,digest]);
      if(!valid(orderId) || res.affectedRows!==1) throw new GuestIssue('CHECK');
    }
  };
}
export async function confirmGuest(id:number,body:unknown,policy:Policy,guard?:Guard){
  const selection=input(body,true);
  const {proof,expires}=body as Ticket;
  if(!valid(id) || typeof proof!=='string' || !/^[0-9a-f]{64}$/.test(proof) || !valid(expires)) throw new GuestIssue('INVALID');
  const receipt=orderReceipt(id,selection,{proof,expires},guard);
  const orderId=await crearPedidoPreliminar(id,[],'Carrito iniciado como invitado',async cx=>{
    if(expires<=Date.now()) throw new GuestIssue('EXPIRED');
    const codes=selection.items.map(x=>x.sku).sort();
    await cx.execute('SELECT codigo_interno FROM articulos WHERE codigo_interno IN ('+codes.map(()=>'?').join(',')+') ORDER BY codigo_interno FOR UPDATE',codes);
    // Si alguien cambia la ficha durante el cierre esperamos su decisión y volvemos
    // a comprobar el SKU, incluido el rubro, antes de emitir un preliminar.
    await cx.execute(`SELECT a.codigo_interno FROM articulos a
      JOIN items i ON i.id=a.item_id JOIN marcas m ON m.id=a.marca_id
      JOIN subcategorias s ON s.id=i.subcategoria_id
      JOIN categorias_principales cp ON cp.id=s.categoria_principal_id
      LEFT JOIN item_detalle d ON d.item_id=i.id
      WHERE a.codigo_interno IN (${codes.map(()=>'?').join(',')})
      ORDER BY a.codigo_interno FOR SHARE`,codes);
    const current=await quote(cx,id,selection,policy,expires,true);
    if(!timingSafeEqual(sign(policy,id,selection.cartId,current),Buffer.from(proof,'hex'))) throw new GuestIssue('CHANGED');
    if(current.totalCents<current.minimumCents) throw new GuestIssue('MINIMUM');
    if(expires<=Date.now()) throw new GuestIssue('EXPIRED');
    return current.lines.map(l=>({codigo_interno:l.sku,cantidad:l.cantidad,precio:l.cents/100,sugerencia:''}));
  },receipt);
  return {orderId,repeated:receipt.repeated};
}
