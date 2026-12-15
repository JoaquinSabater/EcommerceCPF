// 1.5.9 · Sólo en el entorno aislado. La tienda recibe una solicitud.
// Las decisiones de Ventas y Administración quedan fuera de la API de compra.
import type {PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {activeList,guestRows,isGuestSku,project,requireGuestLab} from './guestCatalog';
import {verifiedArmSeller} from './armMode';
import {check,intent,mac,ref32,ref64,same,shape,valid,type Payload,type Draft} from './waDraft';
import {normalizeGuestProfile,type GuestProfile} from './guestRegistration';

type CX=PoolConnection;
type Item={sku:string;cantidad:number};
export type Visitor={attempt:string;subject:string;items:unknown;draft?:Draft};
const rows=async(cx:CX,q:string,args:unknown[]=[]) => (await cx.execute<RowDataPacket[]>(q,args))[0];
async function insert(cx:CX,q:string,args:unknown[]){
  const [r]=await cx.execute<ResultSetHeader>(q,args);
  check(r.affectedRows===1,'CHECK',409);return r.insertId;
}
export function requirePending(){
  check(process.env.GUEST_DETAIL_V159==='1'&&process.env.GUEST_PENDING_V158==='1'&&process.env.GUEST_CART_CHECKOUT==='1'&&
    process.env.GUEST_SHOW_PRICES==='1'&&process.env.GUEST_FIRST_MIN_CENTS==='20000'&&
    process.env.GUEST_ARM_TECHNICAL_V157==='1','OFF',404);
}
async function barrier(cx:CX){
  await requireGuestLab(cx);
  const result=await rows(cx,'SELECT completa FROM arm_barrera WHERE version=159');
  check(result.length===1&&result[0].completa===1,'CHECK',409);
  const seller=await verifiedArmSeller(cx);
  check(valid(seller),'ACCOUNT',403);return seller;
}
export function pendingItems(input:unknown):Item[]{
  check(Array.isArray(input)&&input.length>0&&input.length<=250);
  const seen=new Set<string>();
  return input.map(row=>{
    shape(row,['sku','cantidad']);
    const {sku,cantidad}=row;
    check(isGuestSku(sku)&&valid(cantidad)&&cantidad<=9999&&!seen.has(sku));
    seen.add(sku);return {sku,cantidad};
  });
}
async function quote(cx:CX,items:Item[],deadline:number){
  const list=await activeList(cx,true);
  const codes=items.map(x=>x.sku).sort();
  const marks=codes.map(()=>'?').join(',');
  const result=await rows(cx,'SELECT p.*,calcular_stock_fisico(p.sku)-calcular_stock_comprometido(p.sku) stock FROM ('+
    guestRows+' AND a.codigo_interno IN ('+marks+') ORDER BY a.codigo_interno FOR SHARE) p',['',...codes]);
  const table=new Map(result.map(r=>[r.sku,r]));
  check(result.length===codes.length&&table.size===codes.length,'CHANGED',409);
  let totalCents=0;
  const lines=items.map(({sku,cantidad})=>{
    const row=table.get(sku),published=list.prices.get(sku);
    const p=row&&project(row,true);
    check(p&&published&&valid(p.cents)&&p.cents===published.cents&&p.step===published.step&&
      cantidad%p.step===0&&row.stock!==null&&Number(row.stock)>=cantidad,'CHANGED',409);
    totalCents+=cantidad*p.cents;
    check(valid(totalCents));
    return {sku,cantidad,title:p.description,unitCents:p.cents};
  });
  const expires=Math.min(list.until,deadline);
  check(expires>Date.now(),'EXPIRED',409);
  return {lines,totalCents,minimumCents:20000,expires,tag:list.tag,identities:codes.map(c=>table.get(c)!.item_id)};
}

async function origin(cx:CX,v:Visitor,profile:GuestProfile,key:string){
  const d=v.draft;
  if(!d){
    // La clave del prospecto web pertenece al espacio local del ensayo.
    const series=intent();
    const prospect=await insert(cx,'INSERT INTO arm_ingresos_web (serie) VALUES(?)',[series]);
    const commerce=mac(key,'pending/business',profile.cuit).slice(0,32);
    await insert(cx,"INSERT INTO arm_oportunidades(prospecto_id,comercio,serie,titular,captador,canal,origen,origen_ref,solicitada) "+
      "VALUES(?,?,?,?,'ARM_CAPTACION_DIGITAL','web','web',?,1)",[prospect,commerce,series,v.subject,v.attempt]);
    return prospect;
  }
  const o=await rows(cx,"SELECT prospecto_id,cliente_id,pedido_id FROM arm_oportunidades WHERE serie=? AND titular=? AND canal='whatsapp' "+
    "AND captador='ARM_CAPTACION_DIGITAL' FOR UPDATE",[d.serie,d.titular]);
  check(o.length===1&&o[0].prospecto_id===d.state.arm?.prospectId&&o[0].cliente_id===null&&o[0].pedido_id===null,'ACCOUNT',403);
  return Number(o[0].prospecto_id);
}

async function register(cx:CX,v:Visitor,p:GuestProfile,seller:number,hash:string,q:Awaited<ReturnType<typeof quote>>,key:string){
  // Resolver colisiones por la vía de verificación. Jamás tomar una cuenta existente.
  for(const [kind,value] of [['comercio',p.cuit],['correo',p.email],['telefono',p.phone]]){
    await insert(cx,'INSERT INTO arm_identidades(tipo,referencia,intento) VALUES(?,?,?)',[kind,mac(key,'identity',kind,value),v.attempt]);
  }
  const prospect=await origin(cx,v,p,key);
  const existing=await rows(cx,"SELECT id FROM clientes WHERE prospecto_id=? OR REGEXP_REPLACE(cuit_dni,'[^0-9]','')=? "+
    "OR LOWER(TRIM(email))=? OR REGEXP_REPLACE(telefono,'[^0-9]','')=? LIMIT 1 FOR UPDATE",[prospect,p.cuit,p.email,p.phone]);
  check(!existing.length,'ACCOUNT',403);
  check(!(await rows(cx,'SELECT id FROM pedido_preliminar WHERE prospecto_id=? LIMIT 1 FOR UPDATE',[prospect])).length,'LEGACY',409);
  const customer=await insert(cx,'INSERT INTO clientes(habilitado,razon_social,cuit_dni,email,telefono,vendedor_id,prospecto_id) VALUES(0,?,?,?,?,?,?)',
    [p.business,p.cuit,p.email,p.phone,seller,prospect]);
  check(valid(customer)&&customer!==2223,'ACCOUNT',403);
  const order=await insert(cx,'INSERT INTO pedido_preliminar(cliente_id,vendedor_id,prospecto_id,observaciones_generales) VALUES(?,?,NULL,?)',
    [customer,seller,'Compra como invitado · Pendiente de aprobación de Ventas y Administración']);
  check(valid(order),'CHECK',409);
  for(const l of q.lines)await insert(cx,'INSERT INTO pedido_preliminar_detalle(pedido_preliminar_id,articulo_codigo_interno,cantidad_solicitada,precio_unitario) VALUES(?,?,?,?)',
    [order,l.sku,l.cantidad,(l.unitCents/100).toFixed(2)]);
  const ref=intent();
  const [changed]=await cx.execute<ResultSetHeader>('UPDATE arm_oportunidades SET solicitada=1,cliente_id=?,pedido_id=?,alta_ref=? '+
    'WHERE prospecto_id=? AND titular=? AND cliente_id IS NULL AND pedido_id IS NULL',[customer,order,ref,prospect,v.subject]);
  check(changed.affectedRows===1,'CHECK',409);
  await insert(cx,'INSERT INTO arm_cierres (pedido_id,cliente_id,prospecto_id,vendedor_tecnico_id,por_detalle,captador,canal,origen,origen_ref,alta_ref) '+
    'SELECT pedido_id,cliente_id,prospecto_id,?,1,captador,canal,origen,origen_ref,alta_ref FROM arm_oportunidades WHERE prospecto_id=?',[seller,prospect]);
  await insert(cx,'INSERT INTO arm_solicitudes (pedido_id,cliente_id,prospecto_id,vendedor_id,revision,huella,ficha,intento,titular,canal,total_centavos) '+
    'VALUES(?,?,?,?,?,?,?,?,?,?,?)',[order,customer,prospect,seller,v.draft?.state.version??1,hash,JSON.stringify(p),v.attempt,v.subject,
    v.draft?'whatsapp':'web',q.totalCents]);
  const guard=await rows(cx,'SELECT estado FROM arm_pendientes WHERE pedido_id=?',[order]);
  check(guard.length===1&&guard[0].estado==='pendiente','CHECK',409);
  await insert(cx,'INSERT INTO carrito_invitado_acuses(cart_id,cliente_id,huella,pedido_id) VALUES(UNHEX(?),?,UNHEX(?),?)',
    [v.attempt,customer,hash,order]);
  return {orderId:order,pending:true,stage:'pending',convertedLines:0,totalLines:q.lines.length};
}

// Una consulta por preliminar. Sólo se cuentan renglones asociados a un definitivo
// del mismo cliente y vendedor. Al comprador nunca se le entregan los IDs internos.
export async function guestStage(cx:CX,order:number,attempt:string){
  requirePending();
  const result=await rows(cx,`SELECT p.estado, COUNT(l.id) AS total,
      COUNT(DISTINCT l.articulo_codigo_interno) AS codigos,
      SUM(CASE WHEN COALESCE(l.pedido_id,0)<>0 THEN 1 ELSE 0 END) AS vinculadas,
      COUNT(d.id) AS procesadas,
      SUM(ROUND(l.precio_unitario*100)*l.cantidad_solicitada) AS importe,
      s.total_centavos
    FROM arm_solicitudes s
    JOIN arm_pendientes p ON p.pedido_id=s.pedido_id AND p.cliente_id=s.cliente_id
    JOIN pedido_preliminar_detalle l ON l.pedido_preliminar_id=s.pedido_id
    LEFT JOIN pedidos d ON l.pedido_id>0 AND d.id=l.pedido_id
        AND d.cliente_id=s.cliente_id AND d.vendedor_id=s.vendedor_id
    WHERE s.pedido_id=? AND s.intento=?
    GROUP BY s.pedido_id,p.estado,s.total_centavos`,[order,attempt]);
  check(result.length===1,'CHECK',409);
  const row=result[0],totalLines=Number(row.total),convertedLines=Number(row.procesadas);
  if(!valid(totalLines)||totalLines>250||Number(row.codigos)!==totalLines||
    Number(row.importe)!==Number(row.total_centavos)||Number(row.vinculadas)!==convertedLines)
    return {stage:'review'};
  const stage=convertedLines===totalLines?'processed'
    :convertedLines>0?(row.estado==='aprobado'?'partial':'review')
    :row.estado==='aprobado'?'approved':row.estado==='pendiente'?'pending':'review';
  return {stage,totalLines,convertedLines};
}

export async function pendingCheckout(cx:CX,key:string,v:Visitor,body:Payload){
  requirePending();
  const {attempt,subject,draft}=v;
  check(ref32(attempt)&&ref32(subject)&&key.length>=32);
  if(draft)check(draft.state.arm&&draft.state.accountId===null&&draft.state.intent===attempt&&draft.titular===subject,'ACCOUNT',403);
  const action=body.action;
  check(action==='guestReview'||action==='guestConfirm'||action==='guestStatus');
  // En la web, dos confirmaciones concurrentes comparten este bloqueo. En
  // WhatsApp el llamador ya mantiene bloqueado el borrador del titular. Tomar
  // el bloqueo antes de abrir la primera lectura consistente de la transacción.
  await requireGuestLab(cx);
  if(action==='guestConfirm')await cx.execute('INSERT INTO arm_intentos(intento) VALUES(?) ON DUPLICATE KEY UPDATE intento=intento',[attempt]);
  const seller=await barrier(cx);
  const previous=await rows(cx,'SELECT s.pedido_id,s.huella,s.titular FROM arm_solicitudes s JOIN carrito_invitado_acuses a ON a.cart_id=UNHEX(s.intento) '+
    'AND s.pedido_id=a.pedido_id AND s.cliente_id=a.cliente_id AND a.huella=UNHEX(s.huella) WHERE s.intento=? FOR SHARE',[attempt]);
  if(previous.length){
    const saved=previous[0];
    check(previous.length===1&&saved.titular===subject,'CHECK',409);
    if(action==='guestConfirm')check(same(body.proof,saved.huella)&&body.accepted===true,'USED',409);
    const orderId=Number(saved.pedido_id);
    return {orderId,pending:true,recovered:true,...await guestStage(cx,orderId,attempt)};
  }
  check(!draft?.state.pendingId,'CHECK',409);
  if(action==='guestStatus')return {orderId:null};
  const profile=normalizeGuestProfile(body.profile);
  check(profile,'INVALID',400);
  const items=pendingItems(v.items);
  const deadline=action==='guestReview'?Date.now()+600000:body.expires;
  check(valid(deadline)&&deadline>Date.now()&&deadline<=Date.now()+600000,'EXPIRED',409);
  const q=await quote(cx,items,deadline);
  const proof=mac(key,'pending/v158',subject,attempt,seller,draft?.state.version??1,profile,q);
  const {lines,totalCents,minimumCents,expires}=q;
  if(action==='guestReview')return {lines,totalCents,minimumCents,expires,proof};
  check(ref64(body.proof)&&body.accepted===true);
  check(same(body.proof,proof)&&expires===deadline,'CHANGED',409);
  check(totalCents>=minimumCents,'MINIMUM',409);
  try{return await register(cx,v,profile,seller,proof,q,key)}
  catch(e){
    if((e as {code?:string}).code==='ER_DUP_ENTRY')check(false,'ACCOUNT',403);
    throw e;
  }
}
