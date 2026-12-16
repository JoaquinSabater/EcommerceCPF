// 1.5.10 · Sólo en el entorno aislado. La tienda recibe una solicitud.
// Las decisiones de Ventas y Administración quedan fuera de la API de compra.
import type {PoolConnection,ResultSetHeader,RowDataPacket} from 'mysql2/promise';
import {activeList,guestRows,isGuestSku,project,requireGuestLab} from './guestCatalog';
import {verifiedArmSeller} from './armMode';
import {check,intent,mac,ref32,ref64,same,shape,valid,type Payload,type Draft} from './waDraft';
import {normalizeGuestProfile,type GuestProfile} from './guestRegistration';
import {enqueueNotice} from './guestNotices';

type CX=PoolConnection;
type Item={sku:string;cantidad:number};
export type Visitor={attempt:string;subject:string;items:unknown;draft?:Draft};
const rows=async(cx:CX,q:string,args:unknown[]=[]) => (await cx.execute<RowDataPacket[]>(q,args))[0];
async function insert(cx:CX,q:string,args:unknown[]){
  const [r]=await cx.execute<ResultSetHeader>(q,args);
  check(r.affectedRows===1,'CHECK',409);return r.insertId;
}
export function requirePending(){
  check(process.env.GUEST_PROFILE_V1510==='1'&&process.env.GUEST_DETAIL_V159==='1'&&process.env.GUEST_PENDING_V158==='1'&&process.env.GUEST_CART_CHECKOUT==='1'&&
    process.env.GUEST_SHOW_PRICES==='1'&&process.env.GUEST_FIRST_MIN_CENTS==='20000'&&
    process.env.GUEST_ARM_TECHNICAL_V157==='1','OFF',404);
}
async function barrier(cx:CX){
  await requireGuestLab(cx);
  const result=await rows(cx,'SELECT completa FROM arm_barrera WHERE version=1510');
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

// Validar el padrón bajo la misma transacción en revisión y confirmación. Una
// descripción fiscal distinta también invalida el consentimiento anterior.
async function masters(cx:CX,p:GuestProfile,confirm:boolean){
  const result=await rows(cx,`SELECT p.nombre province,l.nombre city,i.descripcion iva
    FROM provincia p JOIN localidad l ON l.provincia_id=p.id
    JOIN condiciones_iva i ON i.id=?
    WHERE p.id=? AND l.id=? FOR SHARE`,[p.condicion_iva_id,p.provincia_id,p.localidad_id]);
  check(result.length===1&&result[0].province===p.province&&result[0].city===p.city&&
    typeof result[0].iva==='string'&&result[0].iva.trim(),confirm?'CHANGED':'INVALID',confirm?409:400);
  return result[0].iva as string;
}

// El titular de WhatsApp no puede aportar el mapeo. La referencia de campaña
// debe estar asociada por el adaptador de confianza al prospecto del CRM.
async function mappedProspect(cx:CX,d:Draft,p:GuestProfile,seller:number){
  const found=await rows(cx,`SELECT m.crm_id FROM arm_oportunidades o
    JOIN arm_mapa_crm m ON m.prospecto_id=o.prospecto_id
    JOIN prospectos r ON r.id=m.crm_id
    WHERE o.serie=? AND o.titular=? AND o.prospecto_id=? AND o.canal='whatsapp'
      AND o.captador='ARM_CAPTACION_DIGITAL' AND o.cliente_id IS NULL AND o.pedido_id IS NULL
      AND r.vendedor_id=? AND r.convertido=0 AND (r.provincia_id IS NULL OR r.provincia_id=?)
      AND REGEXP_REPLACE(r.cuit,'[^0-9]','')=? AND LOWER(TRIM(r.email))=?
      AND REGEXP_REPLACE(r.telefono,'[^0-9]','')=?
      AND NOT EXISTS(SELECT 1 FROM clientes WHERE prospecto_id=r.id)
    FOR UPDATE`,[d.serie,d.titular,d.state.arm!.prospectId,seller,p.provincia_id,p.cuit,p.email,p.phone]);
  check(found.length===1&&valid(found[0].crm_id),'ACCOUNT',403);
  return Number(found[0].crm_id);
}

async function origin(cx:CX,v:Visitor,p:GuestProfile,seller:number,key:string,mapped:number|null){
  if(v.draft){
    check(valid(mapped),'ACCOUNT',403);
    return {prospect:v.draft.state.arm!.prospectId,crm:mapped};
  }
  // La web sólo vincula una coincidencia íntegra y libre. Una coincidencia
  // parcial, otra asignación o un alta previa requieren conciliación humana.
  const candidates=await rows(cx,`SELECT id,vendedor_id,convertido,provincia_id,
    REGEXP_REPLACE(cuit,'[^0-9]','') doc,LOWER(TRIM(email)) mail,REGEXP_REPLACE(telefono,'[^0-9]','') phone
    FROM prospectos WHERE REGEXP_REPLACE(cuit,'[^0-9]','')=? OR LOWER(TRIM(email))=?
      OR REGEXP_REPLACE(telefono,'[^0-9]','')=? LIMIT 2 FOR UPDATE`,[p.cuit,p.email,p.phone]);
  let crm:number;
  if(candidates.length){
    const r=candidates[0];
    check(candidates.length===1&&valid(r.id)&&r.vendedor_id===seller&&r.convertido===0&&
      (r.provincia_id===null||r.provincia_id===p.provincia_id)&&r.doc===p.cuit&&r.mail===p.email&&r.phone===p.phone,'ACCOUNT',403);
    crm=r.id;
    check(!(await rows(cx,'SELECT prospecto_id FROM arm_mapa_crm WHERE crm_id=? FOR UPDATE',[crm])).length,'ACCOUNT',403);
  }else{
    crm=await insert(cx,`INSERT INTO prospectos(razon_social,nombre,apellido,cuit,telefono,email,provincia_id,vendedor_id,convertido)
      VALUES(?,?,?,?,?,?,?,?,0)`,[p.business,p.nombre,p.apellido,p.cuit,p.phone,p.email,p.provincia_id,seller]);
  }
  check(valid(crm),'ACCOUNT',403);
  const series=intent();
  const prospect=await insert(cx,'INSERT INTO arm_ingresos_web (serie) VALUES(?)',[series]);
  const commerce=mac(key,'pending/business',p.cuit).slice(0,32);
  await insert(cx,"INSERT INTO arm_oportunidades(prospecto_id,comercio,serie,titular,captador,canal,origen,origen_ref,solicitada) "+
    "VALUES(?,?,?,?,'ARM_CAPTACION_DIGITAL','web','web',?,1)",[prospect,commerce,series,v.subject,v.attempt]);
  await insert(cx,'INSERT INTO arm_mapa_crm(prospecto_id,crm_id) VALUES(?,?)',[prospect,crm]);
  return {prospect,crm};
}

async function register(cx:CX,v:Visitor,p:GuestProfile,seller:number,hash:string,q:Awaited<ReturnType<typeof quote>>,key:string,mapped:number|null){
  // Resolver colisiones por la vía de verificación. Jamás tomar una cuenta existente.
  for(const [kind,value] of [['comercio',p.cuit],['correo',p.email],['telefono',p.phone]]){
    await insert(cx,'INSERT INTO arm_identidades(tipo,referencia,intento) VALUES(?,?,?)',[kind,mac(key,'identity',kind,value),v.attempt]);
  }
  const {prospect,crm}=await origin(cx,v,p,seller,key,mapped);
  const existing=await rows(cx,"SELECT id FROM clientes WHERE prospecto_id=? OR REGEXP_REPLACE(cuit_dni,'[^0-9]','')=? "+
    "OR LOWER(TRIM(email))=? OR REGEXP_REPLACE(telefono,'[^0-9]','')=? LIMIT 1 FOR UPDATE",[crm,p.cuit,p.email,p.phone]);
  check(!existing.length,'ACCOUNT',403);
  check(!(await rows(cx,'SELECT id FROM pedido_preliminar WHERE prospecto_id=? LIMIT 1 FOR UPDATE',[crm])).length,'LEGACY',409);
  const customer=await insert(cx,`INSERT INTO clientes(habilitado,razon_social,cuit_dni,email,telefono,vendedor_id,prospecto_id,
    nombre,apellido,contacto,domicilio,localidad_id,condicion_iva_id) VALUES(0,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [p.business,p.cuit,p.email,p.phone,seller,crm,p.nombre,p.apellido,p.contact,p.address,p.localidad_id,p.condicion_iva_id]);
  check(valid(customer)&&customer!==2223,'ACCOUNT',403);
  const [linked]=await cx.execute<ResultSetHeader>(
    'UPDATE prospectos SET convertido=1,provincia_id=? WHERE id=? AND vendedor_id=? AND convertido=0',[p.provincia_id,crm,seller]);
  check(linked.affectedRows===1,'ACCOUNT',403);
  const order=await insert(cx,`INSERT INTO pedido_preliminar(cliente_id,vendedor_id,prospecto_id,observaciones_generales,
    estado,estado_preliminar,categoria_principal_id) VALUES(?,?,NULL,?,NULL,'pendiente',1)`,
    [customer,seller,'Compra como invitado · Pendiente de aprobación de Ventas y Administración']);
  check(valid(order),'CHECK',409);
  for(const l of q.lines)await insert(cx,`INSERT INTO pedido_preliminar_detalle(pedido_preliminar_id,
    articulo_codigo_interno,cantidad_solicitada,precio_unitario,estado_detalle,pedido_id) VALUES(?,?,?,?,NULL,NULL)`,
    [order,l.sku,l.cantidad,(l.unitCents/100).toFixed(2)]);
  const ref=intent();
  const [changed]=await cx.execute<ResultSetHeader>('UPDATE arm_oportunidades SET solicitada=1,cliente_id=?,pedido_id=?,alta_ref=? '+
    'WHERE prospecto_id=? AND titular=? AND cliente_id IS NULL AND pedido_id IS NULL',[customer,order,ref,prospect,v.subject]);
  check(changed.affectedRows===1,'CHECK',409);
  await insert(cx,'INSERT INTO arm_cierres (pedido_id,cliente_id,prospecto_id,vendedor_tecnico_id,por_detalle,captador,canal,origen,origen_ref,alta_ref) '+
    'SELECT pedido_id,cliente_id,prospecto_id,?,1,captador,canal,origen,origen_ref,alta_ref FROM arm_oportunidades WHERE prospecto_id=?',[seller,prospect]);
  // Un solo INSERT. Las columnas generadas por el motor nunca se escriben.
  const json=JSON.stringify(p);
  await insert(cx,`INSERT INTO arm_solicitudes(pedido_id,cliente_id,prospecto_id,crm_id,vendedor_id,revision,
    huella,ficha_original,ficha,intento,titular,canal,total_centavos) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [order,customer,prospect,crm,seller,v.draft?.state.version??1,hash,json,json,v.attempt,v.subject,
      v.draft?'whatsapp':'web',q.totalCents]);
  const guard=await rows(cx,'SELECT estado FROM arm_pendientes WHERE pedido_id=?',[order]);
  check(guard.length===1&&guard[0].estado==='pendiente','CHECK',409);
  await insert(cx,'INSERT INTO carrito_invitado_acuses(cart_id,cliente_id,huella,pedido_id) VALUES(UNHEX(?),?,UNHEX(?),?)',
    [v.attempt,customer,hash,order]);
  await enqueueNotice(cx,order,'receipt');
  return {orderId:order,pending:true,stage:'pending',convertedLines:0,totalLines:q.lines.length};
}

// Una consulta por preliminar. Sólo se cuentan renglones asociados a un definitivo
// del mismo cliente y vendedor. Al comprador nunca se le entregan los IDs internos.
export async function guestStage(cx:CX,order:number,attempt:string){
  requirePending();
  const result=await rows(cx,`SELECT p.estado, COUNT(l.id) AS total,
      COUNT(DISTINCT l.articulo_codigo_interno) AS codigos,
      SUM(CASE WHEN COALESCE(l.pedido_id,0)<>0 THEN 1 ELSE 0 END) AS vinculadas,
      COUNT(d.id) AS procesadas,COUNT(DISTINCT d.id) AS documentos,
      (SELECT COUNT(*) FROM arm_pedidos_definitivos f WHERE f.pedido_id=s.pedido_id) AS destinos,
      SUM(ROUND(l.precio_unitario*100)*l.cantidad_solicitada) AS importe,
      s.total_centavos
    FROM arm_solicitudes s
    JOIN arm_pendientes p ON p.pedido_id=s.pedido_id AND p.cliente_id=s.cliente_id
    JOIN pedido_preliminar_detalle l ON l.pedido_preliminar_id=s.pedido_id
    LEFT JOIN arm_pedidos_definitivos f ON f.pedido_id=s.pedido_id AND f.definitivo_id=l.pedido_id
    LEFT JOIN pedidos d ON l.pedido_id>0 AND d.id=f.definitivo_id
        AND d.cliente_id=s.cliente_id AND d.vendedor_id=s.vendedor_id
    WHERE s.pedido_id=? AND s.intento=?
    GROUP BY s.pedido_id,p.estado,s.total_centavos`,[order,attempt]);
  check(result.length===1,'CHECK',409);
  const row=result[0],totalLines=Number(row.total),convertedLines=Number(row.procesadas);
  if(!valid(totalLines)||totalLines>250||Number(row.codigos)!==totalLines||
    Number(row.importe)!==Number(row.total_centavos)||Number(row.vinculadas)!==convertedLines||
    Number(row.documentos)!==Number(row.destinos))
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
  // El bloqueo de arm_intentos ya serializa las confirmaciones del mismo intento.
  // Una lectura bloqueante de dos acuses inexistentes puede bloquear el intervalo
  // donde ambas sesiones quieren insertar. Leer la instantánea posterior al bloqueo.
  const previous=await rows(cx,'SELECT s.pedido_id,s.huella,s.titular FROM arm_solicitudes s JOIN carrito_invitado_acuses a ON a.cart_id=UNHEX(s.intento) '+
    'AND s.pedido_id=a.pedido_id AND s.cliente_id=a.cliente_id AND a.huella=UNHEX(s.huella) WHERE s.intento=?',[attempt]);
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
  const ivaLabel=await masters(cx,profile,action==='guestConfirm');
  // Sin búsqueda pública de CUIT. Sólo se indica que hace falta verificar la
  // identidad tras revisar la ficha completa. El alta vuelve a comprobar bajo bloqueo.
  if(action==='guestReview'&&process.env.GUEST_ACCOUNT_V165==='1'&&process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1'){
    const found=await rows(cx,"SELECT 1 FROM clientes WHERE REGEXP_REPLACE(cuit_dni,'[^0-9]','')=? "+
      "OR LOWER(TRIM(email))=? OR REGEXP_REPLACE(telefono,'[^0-9]','')=? LIMIT 1",[profile.cuit,profile.email,profile.phone]);
    check(!found.length,'ACCOUNT',403);
  }
  const mapped=draft?await mappedProspect(cx,draft,profile,seller):null;
  const items=pendingItems(v.items);
  const deadline=action==='guestReview'?Date.now()+600000:body.expires;
  check(valid(deadline)&&deadline>Date.now()&&deadline<=Date.now()+600000,'EXPIRED',409);
  const q=await quote(cx,items,deadline);
  const proof=mac(key,'pending/v1510',subject,attempt,seller,draft?.state.version??1,profile,ivaLabel,mapped,q);
  const {lines,totalCents,minimumCents,expires}=q;
  if(action==='guestReview')return {lines,totalCents,minimumCents,expires,proof,ivaLabel};
  check(ref64(body.proof)&&body.accepted===true);
  check(same(body.proof,proof)&&expires===deadline,'CHANGED',409);
  check(totalCents>=minimumCents,'MINIMUM',409);
  try{return await register(cx,v,profile,seller,proof,q,key,mapped)}
  catch(e){
    if((e as {code?:string}).code==='ER_DUP_ENTRY')check(false,'ACCOUNT',403);
    throw e;
  }
}
