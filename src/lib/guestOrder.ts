import {createHash, createHmac, timingSafeEqual} from 'node:crypto';
import type {Pool, PoolConnection, RowDataPacket, ResultSetHeader} from 'mysql2/promise';
import type {DraftReceipt} from './cartCheckout';
import {createCartReader} from './cartStore';
import {resolveCartDraft} from './resolveCartDraft';
import {activeList,guestIdentity,isGuestSku,requireGuestLab} from './guestCatalog';
import {crearPedidoPreliminar} from '@/data/data';
import {armSeller,verifiedArmSeller,accountReceipts,checkAccountSeller,conflictingLedger} from './armMode';
import {queueAccountNotices} from './guestAccountNotices';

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
// Este contexto lo construye exclusivamente el servidor a partir del borrador
// verificado. El cuerpo de revisión/confirmación no admite ninguno de sus campos.
export type ArmFirst={
  series:string;subject:string;
  afterOrder?:(cx:PoolConnection,orderId:number)=>Promise<void>;
};

export async function requireArmFirst(db:ReadDB,id:number,arm:ArmFirst,lock=false){
  if(!valid(id)||![arm.series,arm.subject].every(x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)))
    throw new GuestIssue('ACCOUNT');
  await requireGuestLab(db);
  const seller=await verifiedArmSeller(db);
  // La variante técnica admite vendedor obligatorio. La de 1.5.6 exige NULL.
  const [cols]=await db.execute<RowDataPacket[]>(`SELECT t.TABLE_NAME AS tabla FROM information_schema.TABLES t
    LEFT JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA=t.TABLE_SCHEMA AND c.TABLE_NAME=t.TABLE_NAME
    AND c.COLUMN_NAME='vendedor_id'
    WHERE t.TABLE_SCHEMA=DATABASE() AND t.ENGINE='InnoDB'
    AND t.TABLE_NAME IN ('clientes','pedido_preliminar','pedidos','remitos')
    AND (c.IS_NULLABLE='YES' OR (c.IS_NULLABLE='NO' AND ?=1) OR
      (c.COLUMN_NAME IS NULL AND t.TABLE_NAME IN ('pedidos','remitos')))`,[seller===null?0:1]);
  if(cols.length!==4) throw new GuestIssue('CHECK');
  if(lock){
    // El cliente ya está bloqueado por el acuse. Esperar también las decisiones e
    // inserciones concurrentes de pedidos antes de revalidar la primera compra.
    await db.execute('SELECT revision FROM carrito_invitado_arm_dictamen WHERE cliente_id=? FOR SHARE',[id]);
    const [auth]=await db.execute<RowDataPacket[]>('SELECT id FROM clientes_auth WHERE cliente_id=? FOR SHARE',[id]);
    if(auth.length!==1) throw new GuestIssue('ACCOUNT');
    for(const statement of [
      'SELECT id FROM pedidos WHERE cliente_id=? LIMIT 1 FOR SHARE',
      'SELECT id FROM pedido_preliminar WHERE cliente_id=? LIMIT 1 FOR SHARE',
      "SELECT id FROM remitos WHERE cliente_id=? AND tipo_remito='normal' LIMIT 1 FOR SHARE",
      'SELECT pedido_id FROM carrito_invitado_acuses WHERE cliente_id=? AND pedido_id IS NOT NULL LIMIT 1 FOR SHARE'
    ]){
      const [previous]=await db.execute<RowDataPacket[]>(statement,[id]);
      if(previous.length) throw new GuestIssue('ACCOUNT');
    }
  }
  const [rows]=await db.execute<RowDataPacket[]>(
    'SELECT revision,referencia,auth_id,vence,vendedor_id,alta_verificada,condiciones_verificadas,primera_verificada '+
    'FROM carrito_invitado_arm_habilitacion WHERE cliente_id=? AND serie=? AND titular=? LIMIT 2'+(lock?' FOR SHARE':''),
    [id,arm.series,arm.subject]);
  if(rows.length!==1) throw new GuestIssue('ACCOUNT');
  const row=rows[0],vence=Number(row.vence),revision=Number(row.revision),auth_id=Number(row.auth_id);
  if((row.vendedor_id===null?null:Number(row.vendedor_id))!==seller ||
     row.alta_verificada!==1 || row.condiciones_verificadas!==1 || row.primera_verificada!==1 ||
     !valid(vence)||vence<=Date.now()||!valid(revision)||!valid(auth_id)||
     typeof row.referencia!=='string'||!/^[a-zA-Z0-9_-]{8,64}$/.test(row.referencia)) throw new GuestIssue('ACCOUNT');
  return {vence,revision,referencia:row.referencia,auth_id,vendedor_id:seller,recompra_verificada:0,
    alta_verificada:1,condiciones_verificadas:1,tecnico:0} as const;
}

async function quote(db:ReadDB,id:number,selection:Selection,policy:Policy,expires:number,lock=false,arm?:ArmFirst){
  if(lock){
    // Antes de abrir la primera lectura consistente. Las subconsultas de la vista
    // por sí solas no protegen ni duplicados de identidad ni cambios de remito.
    await db.execute('SELECT revision FROM carrito_invitado_revision WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT revision FROM carrito_invitado_dictamen WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT 1 FROM clientes_auth WHERE cliente_id=? FOR SHARE',[id]);
    await db.execute('SELECT 1 FROM vendedores v JOIN clientes c ON c.vendedor_id=v.id WHERE c.id=? FOR SHARE',[id]);
    await db.execute('SELECT vendedor_id FROM carrito_invitado_tecnico WHERE id=1 FOR SHARE');
    await db.execute("SELECT 1 FROM remitos WHERE cliente_id=? AND tipo_remito='normal' FOR SHARE",[id]);
    await db.execute('SELECT 1 FROM pedidos p JOIN carrito_invitado_dictamen d ON d.remito_id=p.remito_id AND d.cliente_id=p.cliente_id WHERE d.cliente_id=? FOR SHARE',[id]);
  }
  if(arm&&policy.first!==20000)throw new GuestIssue('CHECK');
  const first=arm?await requireArmFirst(db,id,arm,lock):undefined;
  const reader=createCartReader(db);
  const account=await reader.loadAccount(id);
  if(!account) throw new GuestIssue('ACCOUNT');
  const list=await activeList(db,lock);
  // La aplicación recibe decisiones comerciales ya verificadas en el ERP.
  // La existencia de un remito o de una cuenta no sustituye esas validaciones.
  const [status]=first?[[first]]:await db.execute<RowDataPacket[]>(
    'SELECT alta_verificada, recompra_verificada, condiciones_verificadas, revision, referencia, vence, auth_id, vendedor_id, tecnico '+
    'FROM carrito_invitado_habilitacion WHERE cliente_id=? LIMIT 2'+(lock?' FOR SHARE':''),[id]);
  if(status.length!==1 || status[0].alta_verificada!==1) throw new GuestIssue('ACCOUNT');
  const flags=status[0];
  if(!valid(Number(flags.revision)) || !valid(Number(flags.vence)) || !valid(Number(flags.auth_id)) ||
     (arm?flags.vendedor_id!==armSeller():!valid(Number(flags.vendedor_id))) || typeof flags.referencia!=='string' || flags.referencia.length<8 ||
     flags.condiciones_verificadas!==1 || ![0,1].includes(flags.recompra_verificada)) throw new GuestIssue('CHECK');
  if(!arm)try{await checkAccountSeller(db,flags)}catch(e){
    if((e as {code?:string}).code==='ACCOUNT')throw new GuestIssue('ACCOUNT');
    throw e;
  }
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
  if(arm) binding.push(flags.vendedor_id===null?'arm/1.5.6':'arm/1.5.7',arm.series,arm.subject);
  const decision=!arm&&accountReceipts()?{seller:Number(flags.vendedor_id),auth:Number(flags.auth_id),
    technical:flags.tecnico===1,total:totalCents}:undefined;
  return {lines,totalCents,minimumCents,expires:until,binding,decision};
}
export async function reviewGuest(db:ReadDB,id:number,body:unknown,policy:Policy,arm?:ArmFirst){
  const selection=input(body,false);
  if(!valid(id)) throw new GuestIssue('ACCOUNT');
  await requireGuestLab(db);
  if(!await createCartReader(db).loadAccount(id)) throw new GuestIssue('ACCOUNT');
  if(!arm&&await conflictingLedger(db,selection.cartId))throw new GuestIssue('USED');
  const existing=!arm&&accountReceipts();
  const [prior]=await db.execute<RowDataPacket[]>(existing
    ? 'SELECT cliente_id,pedido_id,LOWER(HEX(seleccion)) AS seleccion FROM carrito_recompra_acuses WHERE cart_id=UNHEX(?)'
    : 'SELECT cliente_id,pedido_id FROM carrito_invitado_acuses WHERE cart_id=UNHEX(?)',[selection.cartId]);
  if(prior.length){
    if(existing&&prior[0].seleccion!==selectionHash(id,selection))throw new GuestIssue('USED');
    if(Number(prior[0].cliente_id)!==id||!valid(Number(prior[0].pedido_id)))throw new GuestIssue('USED');
    return {recovered:true,orderId:Number(prior[0].pedido_id)};
  }
  const result=await quote(db,id,selection,policy,Date.now()+900000,false,arm);
  const {lines,totalCents,minimumCents,expires}=result;
  return {lines,totalCents,minimumCents,expires,proof:sign(policy,id,selection.cartId,result).toString('hex')};
}
type Guard = (cx:ReadDB)=>Promise<void>;
type AccountDecision={seller:number;auth:number;technical:boolean;total:number};
const selectionHash=(id:number,selection:Selection)=>
  createHash('sha256').update(JSON.stringify([id,selection])).digest('hex');

// Las cuentas existentes no reservan filas en el registro de altas. La misma
// transacción serializa por cliente y crea un único acuse completo por operación.
function accountReceipt(id:number,selection:Selection,ticket:Ticket,guard:Guard|undefined,
  decision:()=>AccountDecision|undefined):DraftReceipt{
  const digest=createHash('sha256').update(JSON.stringify([id,selection,ticket])).digest('hex');
  let repeated=false;
  return {
    get armTechnical(){return decision()?.technical===true},
    get repeated(){return repeated},
    async find(cx){
      await requireGuestLab(cx);
      // Tomar el bloqueo exclusivo antes de validar la sesión evita dos ascensos de bloqueo concurrentes.
      const [clients]=await cx.execute<RowDataPacket[]>(
        "SELECT id FROM clientes WHERE id=? AND habilitado=1 AND id<>2223 AND COALESCE(razon_social,'')<>'Administrador' FOR UPDATE",[id]);
      if(clients.length!==1)throw new GuestIssue('ACCOUNT');
      if(guard)await guard(cx);
      if(await conflictingLedger(cx,selection.cartId,true))throw new GuestIssue('USED');
      const [rows]=await cx.execute<RowDataPacket[]>(
        'SELECT cliente_id,LOWER(HEX(huella)) AS huella,pedido_id FROM carrito_recompra_acuses WHERE cart_id=UNHEX(?) FOR UPDATE',
        [selection.cartId]);
      if(!rows.length)return null;
      const row=rows[0];
      if(row.huella!==digest||Number(row.cliente_id)!==id||!valid(Number(row.pedido_id)))throw new GuestIssue('USED');
      repeated=true;
      return Number(row.pedido_id);
    },
    async save(cx,orderId,checked){
      const verified=decision();
      if(!verified||!accountReceipts()||!valid(orderId)||orderId>2147483647||checked.length!==selection.items.length)
        throw new GuestIssue('CHECK');
      const items=checked.map((line,i)=>{
        const {sku,cantidad}=selection.items[i],centavos=Math.round(line.precio*100);
        if(sku!==line.codigo_interno||cantidad!==line.cantidad||!valid(centavos))throw new GuestIssue('CHECK');
        return {sku,cantidad,centavos};
      });
      const totalCentavos=items.reduce((sum,l)=>sum+l.cantidad*l.centavos,0);
      if(totalCentavos!==verified.total)throw new GuestIssue('CHECK');
      const [written]=await cx.execute<ResultSetHeader>(
        'INSERT INTO carrito_recompra_acuses (cart_id,cliente_id,auth_id,vendedor_id,tecnico,huella,seleccion,pedido_id,contenido) '+
        'VALUES (UNHEX(?),?,?,?,?,UNHEX(?),UNHEX(?),?,?)',
        [selection.cartId,id,verified.auth,verified.seller,Number(verified.technical),digest,selectionHash(id,selection),
         orderId,JSON.stringify({pedido:orderId,items,totalCentavos})]);
      if(written.affectedRows!==1)throw new GuestIssue('CHECK');
      await queueAccountNotices(cx,orderId,id);
    }
  };
}

function orderReceipt(id:number,selection:Selection,ticket:Ticket,guard?:Guard,arm?:ArmFirst):DraftReceipt {
  const seller=arm?armSeller():null;
  if(seller!==null&&typeof arm?.afterOrder!=='function')throw new GuestIssue('CHECK');
  const data=arm?[id,selection,ticket,arm.series,arm.subject]:[id,selection,ticket];
  const digest=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  let repeated=false;
  return {
    ...(seller!==null?{armTechnical:true as const}:{}),
    get repeated(){return repeated},
    async find(cx){
      await requireGuestLab(cx);
      // Si el pedido viene de WhatsApp, bloquear la revisión en esta misma transacción.
      if(guard) await guard(cx);
      const [clients]=await cx.execute<RowDataPacket[]>(
        "SELECT id FROM clientes WHERE id=? AND habilitado=1 AND id<>2223 AND COALESCE(razon_social,'')<>'Administrador' FOR UPDATE",[id]);
      if(clients.length!==1) throw new GuestIssue('ACCOUNT');
      if(!arm&&await conflictingLedger(cx,selection.cartId,true))throw new GuestIssue('USED');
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
      if(arm){
        if(seller!==await verifiedArmSeller(cx))throw new GuestIssue('CHECK');
        const [proof]=await cx.execute<RowDataPacket[]>(
          'SELECT id FROM pedido_preliminar WHERE id=? AND cliente_id=? AND (vendedor_id <=> ?) FOR SHARE',[orderId,id,seller]);
        if(proof.length!==1) throw new GuestIssue('CHECK');
        // El mismo PoolConnection que guarda cabecera, detalle y acuse.
        await arm.afterOrder?.(cx as PoolConnection,orderId);
      }
    }
  };
}
export async function confirmGuest(id:number,body:unknown,policy:Policy,guard?:Guard,arm?:ArmFirst){
  if(arm&&!guard)throw new GuestIssue('CHECK');
  const selection=input(body,true);
  const {proof,expires}=body as Ticket;
  if(!valid(id) || typeof proof!=='string' || !/^[0-9a-f]{64}$/.test(proof) || !valid(expires)) throw new GuestIssue('INVALID');
  let decision:AccountDecision|undefined;
  const receipt=!arm&&accountReceipts()
    ? accountReceipt(id,selection,{proof,expires},guard,()=>decision)
    : orderReceipt(id,selection,{proof,expires},guard,arm);
  const orderId=await crearPedidoPreliminar(id,[],arm?'Primera compra ARM':'Carrito iniciado como invitado',async cx=>{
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
    const current=await quote(cx,id,selection,policy,expires,true,arm);
    if(!timingSafeEqual(sign(policy,id,selection.cartId,current),Buffer.from(proof,'hex'))) throw new GuestIssue('CHANGED');
    if(current.totalCents<current.minimumCents) throw new GuestIssue('MINIMUM');
    if(expires<=Date.now()) throw new GuestIssue('EXPIRED');
    decision=current.decision;
    return current.lines.map(l=>({codigo_interno:l.sku,cantidad:l.cantidad,precio:l.cents/100,sugerencia:''}));
  },receipt);
  return {orderId,repeated:receipt.repeated};
}
