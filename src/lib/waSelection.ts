// 1.5.9 · Puente de ensayo. Sólo acepta una base local sin red y activación explícita.
import {guestStage,pendingCheckout,requirePending} from './guestPending';
import {demandKey,flowEnabled,stockFlow} from './stockFlow';
import {acceptStock} from './guestStock';
import {getRateLimiter} from './rate-limit';
import {armSeller} from './armMode';
import {createHmac,randomInt} from 'node:crypto';
import {NextRequest,NextResponse} from 'next/server';
import type {PoolConnection,RowDataPacket} from 'mysql2/promise';
import {db} from '@/data/mysql';
import {POST as signIn} from '@/app/api/auth/login/route';
import {verifyAuth,isAdmin} from './auth';
import {accountEnabled,activeAccount,cookie165} from './guestSession';
import {activeList,isGuestSku,requireGuestLab,guestRows,project} from './guestCatalog';
import {confirmGuest,reviewGuest,requireArmFirst,type ArmFirst} from './guestOrder';
import {captureOpportunity,requestOpportunity,opportunityStatus,bindOpportunity,
  requireOpportunity,orderOpportunity} from './armOpportunity';
import {guestAdditional,guestDifferences} from './guestDifferences';
import {check,DAY,enabled,findDraft,intent,live,mac,parseItems,persist,Problem,receipt,
  ref32,ref64,reference,same,sha,shape,transaction,valid} from './waDraft';
import type {Draft,Line,Payload,State} from './waDraft';

const headers={'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'};
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
function failure(e:unknown){
  if(e instanceof Problem)return reply({code:e.code},e.status);
  const code=(e as {code?:string})?.code;
  if(code && ['CHANGED','INVALID','EXPIRED','CHECK','ACCOUNT','MINIMUM','USED','LEGACY'].includes(code))
    return reply({code},code==='INVALID'?400:code==='ACCOUNT'?403:409);
  return reply({code:'UNAVAILABLE'},503);
}
const digitalEnabled=()=>process.env.GUEST_ARM_V156==='1';
function firstCheck(arm?:ArmFirst){
  if(!arm)return undefined;
  return (cx:Pick<PoolConnection,'execute'>,id:number)=>requireArmFirst(cx,id,arm);
}
// El acuse sigue siendo consultable al cambiar de etapa. Se comprueba la identidad
// actual, no se reutiliza la autorización comercial vencida para generar ventas.
async function checkReceiptOwner(cx:PoolConnection,d:Draft,orderId:number){
  const s=d.state;
  check(s.arm&&s.accountId&&valid(s.arm.authId),'ACCOUNT',403);
  const [rows]=await cx.execute<RowDataPacket[]>(`SELECT c.id FROM clientes c
    JOIN clientes_auth a ON a.cliente_id=c.id
    WHERE c.id=? AND c.habilitado=1 AND c.id<>2223 AND COALESCE(c.razon_social,'')<>'Administrador'
    AND c.prospecto_id=? AND a.id=? AND (SELECT COUNT(*) FROM clientes_auth WHERE cliente_id=c.id)=1 FOR SHARE`,
    [s.accountId,s.arm.prospectId,s.arm.authId]);
  check(rows.length===1,'ACCOUNT',403);
  const current=await opportunityStatus(cx,d.serie,d.titular);
  check(current&&current.accountId===s.accountId&&current.orderId===orderId,'CHECK',409);
  // El pase de cartera no altera el vendedor de la operación. Tras el archivo
  // del preliminar exigir su vínculo con el definitivo del mismo cliente.
  const seller=armSeller();
  // Un acuse puede abarcar varios documentos. Cualquier destino inconsistente
  // invalida la consulta en vez de ocultarlo o duplicar la fila de cierre.
  const [closures]=await cx.execute<RowDataPacket[]>(`SELECT z.pedido_id FROM arm_cierres z
    LEFT JOIN pedido_preliminar p ON p.id=z.pedido_id
    WHERE z.pedido_id=? AND z.cliente_id=? AND z.prospecto_id=? AND z.captador='ARM_CAPTACION_DIGITAL'
      AND (z.vendedor_tecnico_id <=> ?)
      AND (p.id IS NOT NULL OR EXISTS(SELECT 1 FROM arm_pedidos_definitivos f
        WHERE f.pedido_id=z.pedido_id AND f.cliente_id=z.cliente_id))
      AND (p.id IS NULL OR (p.cliente_id=z.cliente_id AND (p.vendedor_id <=> z.vendedor_tecnico_id)))
      AND NOT EXISTS (SELECT 1 FROM arm_pedidos_definitivos f
        LEFT JOIN arm_fuente_pedidos d ON d.id=f.definitivo_id AND d.cliente_id=z.cliente_id
          AND (d.vendedor_id <=> z.vendedor_tecnico_id)
        WHERE f.pedido_id=z.pedido_id AND (f.cliente_id<>z.cliente_id OR d.id IS NULL)) FOR SHARE`,
    [orderId,s.accountId,s.arm.prospectId,seller]);
  check(closures.length===1,'CHECK',409);
}
function settings(){
  const env=process.env;
  check(env.NEXT_PUBLIC_GUEST_CART==='1'&&env.GUEST_CART_ENABLED==='1'&&env.GUEST_WHATSAPP_V155==='1','OFF',404);
  const origin=env.GUEST_CART_ORIGIN,secret=env.GUEST_ARM_SECRET,key=env.JWT_SECRET;
  check(origin&&origin.startsWith('https://')&&new URL(origin).origin===origin&&secret&&secret.length>=32&&
    key&&key.length>=32&&secret!==key&&env.GUEST_FIRST_MIN_CENTS==='20000'&&env.GUEST_REPEAT_MIN_CENTS==='0','OFF',503);
  return {origin,secret,key:mac(key,'wa/v155',origin)};
}
async function raw(req:NextRequest){
  const max=32768;
  check(req.method==='POST'&&req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json'&&
    req.body&&Number(req.headers.get('content-length'))<=max);
  const reader=req.body.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  try{
    for(;;){
      const part=await reader.read();
      if(part.done)break;
      size+=part.value.length;
      if(size>max){await reader.cancel();throw new Problem(413,'INVALID')}
      chunks.push(part.value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }finally{reader.releaseLock()}
}
function parse(s:string):Payload{
  try{
    const x=JSON.parse(s);
    check(x&&typeof x==='object'&&!Array.isArray(x)&&typeof x.action==='string');
    return x;
  }catch{throw new Problem(400,'INVALID')}
}

export async function armSelection(req:NextRequest){
  try{
    const {origin,secret,key}=settings();
    const stamp=req.headers.get('x-cpf-time');
    check(!req.headers.has('origin')&&!req.headers.has('cookie')&&stamp&&/^\d{10}$/.test(stamp)&&
      Math.abs(Date.now()-Number(stamp)*1000)<60000,'DENIED',403);
    const text=await raw(req);
    const signature=createHmac('sha256',secret).update(stamp+'.'+text).digest('hex');
    check(same(req.headers.get('x-cpf-signature'),signature),'DENIED',403);
    const payload=parse(text);
    const {action,series,subject,revision,accountId,capture}=payload;
    const base=['action','series','subject','revision'];
    check(ref32(series)&&ref32(subject)&&valid(revision));
    const digital=digitalEnabled()&&action==='issue'&&accountId===null;
    if(action==='register')check(digitalEnabled(),'OFF',404);
    shape(payload,base.concat(action==='issue'?(digital?['accountId','items','capture']:['accountId','items']):
      action==='register'?['capture']:action==='bind'?['accountId']:action==='renew'?['generation']:[]));
    return await transaction(db,async cx=>{
      const now=Date.now();
      const old=await findDraft(cx,'serie',series);
      if(old){
        check(old.titular===subject,'GONE',404);
        if(old.state.arm&&action!=='revoke')check(digitalEnabled(),'OFF',404);
      }
      if(action==='register'){
        check(!old||(old.state.arm&&!old.state.revoked),'CHECK',409);
        return reply({opportunity:await captureOpportunity(cx,series,subject,capture)});
      }
      const link=(d:Draft)=>reply({revision:d.state.revision,expires:d.state.expires,url:origin+'/invitado/seleccion#'+reference(key,d)});
      if(action==='issue'){
        check(accountId===null||valid(accountId));
        const items=parseItems(payload.items,20);
        check(items.every(i=>i.title.length<=120));
        let arm:State['arm'];
        if(old){
          check(!old.state.revoked,'GONE',404);
          check(!old.state.existingFrom&&!!old.state.arm===digital,'CHECK',409);
        }
        if(digital){
          // La identidad y el primer origen se cotejan incluso si el PDF ya se emitió.
          shape(capture,['prospectId','commerce','origin','originRef']);
          check(valid(capture.prospectId));
          await captureOpportunity(cx,series,subject,capture);
          arm={prospectId:capture.prospectId};
        }else if(digitalEnabled()&&!old){
          // Una serie registrada por un prospecto no puede volverse un carrito
          // de cuenta existente por un segundo mensaje del adaptador.
          check(!await opportunityStatus(cx,series,subject),'CHECK',409);
        }
        const issued=sha(JSON.stringify({items,accountId}));
        if(old){
          if(old.state.revision===revision&&old.state.issued===issued){
            live(old);
            return link(old);
          }
          check(revision>old.state.revision,'STALE',409);
          check(!(await receipt(cx,old.state)),'USED',409);
          // Una nueva cotización no puede pisar una edición del cliente.
          check(!old.state.edited&&!old.state.signup&&old.state.accountId===accountId,'MERGE',409);
        }
        if(accountId!==null)await enabled(cx,accountId);
        const list=await activeList(cx);
        check(items.every(item=>{
          const value=list.prices.get(item.sku);
          return value&&value.cents===item.unitCents&&item.cantidad%value.step===0;
        }),'CHANGED',409);
        if(accountId!==null)check(!(await guestDifferences(cx,accountId,items)).length,'CHANGED',409);
        else {
          // Entre el PDF y el enlace también puede agotarse una variante. Ni el
          // enlace ni la edición de una selección constituyen una reserva.
          const [rows]=await cx.execute<RowDataPacket[]>(
            'SELECT p.*, calcular_stock_fisico(p.sku)-calcular_stock_comprometido(p.sku) AS available FROM ('+
            guestRows+' AND a.codigo_interno IN ('+items.map(()=>'?').join(',')+')) p',
            ['',...items.map(i=>i.sku)]);
          const byCode=new Map(rows.map(r=>[r.sku,r]));
          check(rows.length===items.length&&items.every(i=>{
            const row=byCode.get(i.sku);
            return row && project(row,true)?.cents===i.unitCents && Number(row.available)>=i.cantidad &&
              Number(row.step)===list.prices.get(i.sku)?.step;
          }),'CHANGED',409);
        }
        const d:Draft={serie:series,titular:subject,enlace:'',state:{revision,version:1,items,accountId,arm,
          signup:false,edited:false,issued,expires:now+DAY,until:now+7*DAY,generation:1,intent:intent()}};
        d.enlace=sha(reference(key,d));
        await persist(cx,d,!old);
        return link(d);
      }
      check(old&&old.state.revision===revision,'GONE',404);
      const s=old.state;
      if(action==='revoke'){
        s.revoked=true;delete s.otp;await persist(cx,old);
        return reply({revoked:true});
      }
      check(!s.revoked&&s.until>now,'GONE',404);
      if(action==='status')return reply({revision,generation:s.generation,signup:s.signup,bound:!!s.accountId,
        edited:s.edited,received:!!await receipt(cx,s),expires:s.expires,
        opportunity:s.arm?await opportunityStatus(cx,series,subject):undefined});
      if(action==='renew'){
        check(payload.generation===s.generation,'STALE',409);
        s.generation++;s.expires=Math.min(s.until,now+DAY);delete s.otp;
        old.enlace=sha(reference(key,old));
        await persist(cx,old);return link(old);
      }
      live(old);
      if(action==='code'){
        check(!s.accountId,'LOGIN',401);
        check(!s.otp||s.otp.until<=now+240000,'WAIT',429);
        const code=String(randomInt(10000000,100000000));
        s.otp={digest:mac(key,'otp',old.enlace,code),attempts:0,until:now+300000};
        await persist(cx,old);
        // Sólo al adaptador que verificó el chat original. Jamás en el enlace de tienda.
        return reply({code,expires:s.otp.until});
      }
      check(action==='bind'&&valid(accountId));
      check(!s.pendingId,'USED',409);
      check(s.signup&&(!s.accountId||s.accountId===accountId),'ACCOUNT',403);
      if(s.arm){
        const orderId=await receipt(cx,s);
        if(orderId){
          await checkReceiptOwner(cx,old,orderId);
          return reply({bound:true});
        }
        armSeller();
        const grant=await requireArmFirst(cx,accountId,{series,subject});
        check(!s.accountId||s.arm.authId===grant.auth_id,'ACCOUNT',403);
        await bindOpportunity(cx,series,subject,accountId);
        s.arm.authId=grant.auth_id;
      }else await enabled(cx,accountId);
      if(!s.accountId){s.accountId=accountId;s.version++;delete s.otp;await persist(cx,old)}
      return reply({bound:true});
    });
  }catch(e){return failure(e)}
}

const cookieName='__Secure-cpf-selection';
function session(key:string,d:Draft,res:NextResponse){
  const until=Math.min(d.state.expires,Date.now()+1800000);
  res.cookies.set(cookieName,until+'.'+mac(key,'session',d.enlace,d.state.accountId,until),{
    secure:true,httpOnly:true,sameSite:'strict',path:'/api/invitado/seleccion',expires:new Date(until)
  });
  return res;
}
function established(req:NextRequest,key:string,d:Draft){
  const cookie=req.cookies.get(cookieName)?.value||'';
  const [time,digest]=cookie.split('.');
  return /^\d{13}$/.test(time)&&Number(time)>Date.now()&&same(digest,mac(key,'session',d.enlace,d.state.accountId,Number(time)));
}
async function authenticate(req:NextRequest,b:Payload){
  check(typeof b.cuil==='string'&&/^\d{7,11}$/.test(b.cuil)&&typeof b.password==='string'&&b.password.length>0&&b.password.length<=256,'LOGIN',401);
  await requireGuestLab(db);
  const result=await signIn(new Request(req.url,{method:'POST',headers:req.headers,body:JSON.stringify({cuil:b.cuil,password:b.password})}));
  check(result.status!==429,'WAIT',429);
  const user=(await result.json()).cliente;
  check(result.ok&&valid(user?.id)&&!user.isAdmin,'LOGIN',401);
  return Number(user.id);
}
function view(s:State,orderId?:number,progress?:Awaited<ReturnType<typeof guestStage>>){
  return reply({revision:s.revision,version:s.version,account:s.accountId!==null,signup:s.signup,items:s.items,orderId,
    pending:s.pendingId?true:undefined,...progress,
    digital:s.arm?true:undefined});
}
async function edit(cx:PoolConnection,s:State,items:unknown,arm?:ArmFirst){
  check(Array.isArray(items)&&items.length&&items.length<=250);
  const previous=new Map(s.items.map(item=>[item.sku,item]));
  const unique=new Set<string>(),refresh:string[]=[];
  const requested=items.map((x:unknown)=>{
    shape(x,x&&typeof x==='object'&&Object.hasOwn(x,'unitCents')?['sku','cantidad','unitCents']:['sku','cantidad']);
    const {sku,cantidad,unitCents}=x;
    check(isGuestSku(sku)&&!unique.has(sku)&&valid(cantidad)&&cantidad<=9999);
    unique.add(sku);
    const before=previous.get(sku);
    if(!before||unitCents!==undefined&&unitCents!==before.unitCents){
      check(s.accountId,'ACCOUNT',403);
      refresh.push(sku);
    }
    return {sku,cantidad,unitCents};
  });
  const prices=refresh.length?await guestAdditional(cx,s.accountId!,refresh,firstCheck(arm)):[];
  const fresh=new Map(prices.map(p=>[p.sku,p]));
  const next:Line[]=requested.map(({sku,cantidad,unitCents})=>{
    const ref=fresh.get(sku)??previous.get(sku);
    check(ref&&(!fresh.has(sku)||cantidad%ref.cantidad===0),'CHANGED',409);
    check(unitCents===undefined||unitCents===ref.unitCents,'CHANGED',409);
    return {sku,cantidad,unitCents:ref.unitCents,title:ref.title};
  });
  s.items=parseItems(next,250);
  s.edited=true;s.intent=intent();s.until=Date.now()+7*DAY;s.version++;
}

const guestFields:Record<string,string[]>={guestReview:['profile'],guestConfirm:['profile','expires','proof','accepted'],guestStatus:[],
  stockReview:[],stockApply:['proof','expires','quantities','extra']};
function stockRequest(action:unknown){return action==='stockReview'||action==='stockApply'}
async function guestAction(cx:PoolConnection,key:string,v:Parameters<typeof pendingCheckout>[2],b:Payload){
  if(stockRequest(b.action))return stockFlow(cx,key,v,b);
  const result=await pendingCheckout(cx,key,v,b);
  if(flowEnabled()&&b.action==='guestConfirm'&&'orderId' in result&&result.orderId&&!('recovered' in result))
    await acceptStock(cx,demandKey(key,v),v.items as {sku:string;cantidad:number}[],result.orderId);
  return result;
}

// El identificador del carrito por sí solo nunca permite recuperar un pedido.
// Cada navegador aporta además una sesión firmada sin datos de la ficha.
async function webGuest(req:NextRequest,key:string,b:Payload){
  requirePending();
  check(!req.cookies.has('auth_token')&&!req.cookies.has('auth_user')&&!req.cookies.has('prospecto_token'),'ACCOUNT',403);
  const {action,cartId}=b;
  if(accountEnabled()&&req.cookies.has(cookie165)&&action!=='guestStatus'){
    check(!await activeAccount(db,req,process.env.JWT_SECRET!),'ACCOUNT',403);
  }
  check(typeof action==='string'&&Object.hasOwn(guestFields,action)&&ref32(cartId));
  shape(b,['source','action','cartId','items',...guestFields[action]]);
  const name='__Secure-cpf-web-guest';
  const [id,end,proof]=(req.cookies.get(name)?.value||'').split('.');
  const signed=ref32(id)&&/^\d{13}$/.test(end)&&Number(end)>Date.now()&&same(proof,mac(key,'web/session',id,end));
  check(signed||action==='guestReview'||action==='stockReview','LOGIN',401);
  const subject=signed?id:intent();
  const attempt=mac(key,'web/intent',subject,cartId).slice(0,32);
  const result=await transaction(db,cx=>guestAction(cx,key,{subject,attempt,items:b.items},b));
  const res=reply(result);
  if(!signed){
    const until=String(Date.now()+DAY);
    res.cookies.set(name,subject+'.'+until+'.'+mac(key,'web/session',subject,until),{
      secure:true,httpOnly:true,sameSite:'strict',path:'/api/invitado/seleccion',expires:new Date(Number(until))});
  }
  return res;
}
export async function customerSelection(req:NextRequest){
  try{
    const {origin,key}=settings();
    check(req.headers.get('origin')===origin&&(!req.headers.has('sec-fetch-site')||req.headers.get('sec-fetch-site')==='same-origin'),'ORIGIN',403);
    const b=parse(await raw(req));
    if(stockRequest(b.action)){
      check(flowEnabled(),'OFF',404);
      const ip=req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')||'unknown';
      check(getRateLimiter().check('guest-stock:'+ip,30,60000).allowed,'LIMIT',429);
    }
    if(accountEnabled()&&(b.action==='guestReview'||b.action==='useAccount')){
      const ip=req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')||'local';
      check(getRateLimiter().check('check165:'+sha(ip),30,60000).allowed,'LIMIT',429);
    }
    if(b.source==='web')return await webGuest(req,key,b);
    const {ref,action}=b;
    check(ref64(ref)&&typeof action==='string');
    const fields:Record<string,string[]>={open:[],verify:['code'],login:['cuil','password'],signup:['version'],
      save:['version','items'],review:['version'],confirm:['version','expires','proof']};
    if(accountEnabled())fields.useAccount=['version'];
    const pending=Object.hasOwn(guestFields,action);
    if(pending)fields[action]=['version',...guestFields[action]];
    check(Object.hasOwn(fields,action));
    shape(b,['action','ref',...fields[action]]);
    check(!req.cookies.has('prospecto_token'),'ACCOUNT',403);
    const current=verifyAuth(req);
    if(req.cookies.has('auth_token')||req.cookies.has('auth_user')){
      check(current.authenticated&&current.user&&current.user.authenticatedByPassword&&!isAdmin(current.user),'LOGIN',401);
    }
    const loginId=action==='login'?await authenticate(req,b):undefined;
    const hash=sha(ref);
    const policy={key:Buffer.from(mac(key,'wa/checkout',hash),'hex'),first:20000,repeat:0};
    const outcome=await transaction(db,async cx=>{
      const d=await findDraft(cx,'enlace',hash);
      live(d);
      const s=d.state;
      if(s.arm)check(digitalEnabled(),'OFF',404);
      if(action==='useAccount'){
        // Sólo después de verificar el enlace por código y la contraseña de la cuenta.
        check(s.arm&&!s.pendingId&&!s.accountId&&!s.signup&&established(req,key,d),'ACCOUNT',403);
        check(s.version===b.version,'STALE',409);
        const row=await activeAccount(cx,req,process.env.JWT_SECRET!,true);
        check(row&&row.doc.length===11,'ACCOUNT',403);
        const [match]=await cx.execute<RowDataPacket[]>(`SELECT r.id FROM arm_oportunidades o
          JOIN arm_mapa_crm m ON m.prospecto_id=o.prospecto_id JOIN prospectos r ON r.id=m.crm_id
          WHERE o.serie=? AND o.titular=? AND o.prospecto_id=? AND o.canal='whatsapp' AND o.captador='ARM_CAPTACION_DIGITAL'
            AND o.cliente_id IS NULL AND o.pedido_id IS NULL AND o.solicitada=0 AND r.convertido=0 AND r.vendedor_id=?
            AND REGEXP_REPLACE(r.cuit,'[^0-9]','')=? AND NOT EXISTS (SELECT 1 FROM clientes c WHERE c.prospecto_id=r.id)
            AND NOT EXISTS (SELECT 1 FROM pedido_preliminar p WHERE p.prospecto_id=r.id) FOR UPDATE`,
          [d.serie,d.titular,s.arm.prospectId,armSeller(),row.doc]);
        check(match.length===1&&!(await receipt(cx,s)),'ACCOUNT',403);
        await enabled(cx,row.id);
        // Nunca cambiar la ficha, el vendedor ni atribuir una venta nueva al captador.
        s.existingFrom=s.arm.prospectId;delete s.arm;delete s.otp;
        s.accountId=row.id;s.version++;s.edited=true;
        await persist(cx,d);
        return view(s);
      }
      if(s.existingFrom)check(accountEnabled(),'OFF',404);
      // La sesión clásica nunca reemplaza el código de un enlace de prospecto.
      const prospectLink=accountEnabled()&&!!s.arm&&!s.accountId;
      if(current.user&&!prospectLink)check(current.user.id===s.accountId,'GONE',404);
      if(loginId!==undefined)check(loginId===s.accountId,'GONE',404);
      if(action==='verify'){
        check(!s.accountId&&typeof b.code==='string'&&/^\d{8}$/.test(b.code),'LOGIN',401);
        const otp=s.otp;
        check(otp&&otp.until>Date.now()&&otp.attempts<5,'LOGIN',401);
        if(!same(otp.digest,mac(key,'otp',hash,b.code))){
          otp.attempts++;await persist(cx,d);
          return reply({code:'LOGIN'},401);
        }
        delete s.otp;
        await persist(cx,d);
        return session(key,d,view(s,await receipt(cx,s),s.pendingId?await guestStage(cx,s.pendingId,s.intent):undefined));
      }
      const webUser=accountEnabled()&&(req.cookies.has(cookie165)||!!current.user)
        ?await activeAccount(cx,req,process.env.JWT_SECRET!,true):null;
      if(webUser&&s.accountId)check(webUser.id===s.accountId,'GONE',404);
      if((webUser||current.user)&&!s.accountId&&((pending&&action!=='guestStatus')||action==='signup'))check(false,'ACCOUNT',403);
      check(loginId||(current.user&&!prospectLink)||(webUser&&s.accountId===webUser.id)||established(req,key,d),'LOGIN',401);
      if(pending){
        check(s.arm&&s.accountId===null&&(!current.user||(prospectLink&&action==='guestStatus')),'ACCOUNT',403);
        check(b.version===s.version,'STALE',409);
        const result=await guestAction(cx,key,{draft:d,subject:d.titular,attempt:s.intent,
          items:s.items.map(({sku,cantidad})=>({sku,cantidad}))},b);
        if('orderId' in result&&valid(result.orderId)&&!s.pendingId){
          s.signup=true;s.pendingId=result.orderId;delete s.otp;
          await persist(cx,d);
        }
        return reply(result);
      }
      const orderId=await receipt(cx,s);
      if(s.pendingId){
        check(action==='open','USED',409);
        return view(s,orderId,await guestStage(cx,s.pendingId,s.intent));
      }
      let arm:ArmFirst|undefined;
      if(s.accountId&&s.arm){
        if(orderId)await checkReceiptOwner(cx,d,orderId);
        else{
          armSeller();
          const {serie:series,titular:subject}=d;
          const accountId=s.accountId;
          arm={series,subject,afterOrder:async (tx,id)=>{await orderOpportunity(tx,series,subject,accountId,id)}};
          const grant=await requireArmFirst(cx,accountId,arm);
          check(grant.auth_id===s.arm.authId,'ACCOUNT',403);
          await requireOpportunity(cx,series,subject,accountId);
        }
      }else if(s.accountId)await enabled(cx,s.accountId);
      if(action==='open'||action==='login'){
        const result=view(s,orderId);
        return loginId?session(key,d,result):result;
      }
      check(b.version===s.version,'STALE',409);
      if(orderId){
        check(action==='review'||action==='confirm','USED',409);
        return reply({orderId,recovered:true});
      }
      if(action==='signup'){
        check(!s.accountId,'ACCOUNT',403);
        if(s.arm)await requestOpportunity(cx,d.serie,d.titular);
        if(!s.signup){s.signup=true;await persist(cx,d)}
        return view(s);
      }
      if(action==='save'){
        await edit(cx,s,b.items,arm);
        await persist(cx,d);
        return view(s);
      }
      check(s.accountId,'ACCOUNT',403);
      const id=s.accountId;
      const selection={cartId:s.intent,items:s.items.map(({sku,cantidad})=>({sku,cantidad}))};
      if(action==='review'){
        const differences=await guestDifferences(cx,id,s.items,firstCheck(arm));
        if(differences.length)return reply({code:'DIFFERENCES',differences},409);
        const checked=await reviewGuest(cx,id,selection,policy,arm);
        if('orderId' in checked)return reply({orderId:checked.orderId});
        return reply({...checked,canConfirm:process.env.GUEST_CART_CHECKOUT==='1'});
      }
      check(action==='confirm'&&process.env.GUEST_CART_CHECKOUT==='1','OFF',404);
      return {id,selection,arm,webSession:!!webUser};
    });
    if(outcome instanceof Response)return outcome;
    const {id,selection,arm}=outcome;
    // Comprobar de nuevo bajo el bloqueo de la misma transacción que crea el acuse.
    // Así no quedan conexiones esperando un segundo turno en el pool.
    const result=await confirmGuest(id,{...selection,proof:b.proof,expires:b.expires},policy,async cx=>{
      const d=await findDraft(cx,'enlace',hash);
      live(d);
      if(outcome.webSession)check((await activeAccount(cx,req,process.env.JWT_SECRET!,true))?.id===id,'ACCOUNT',403);
      check(d.state.accountId===id&&d.state.version===b.version&&d.state.intent===selection.cartId,'STALE',409);
      check(!!arm===!!d.state.arm,'CHECK',409);
      if(arm)check(d.serie===arm.series&&d.titular===arm.subject,'CHECK',409);
    },arm);
    return reply(result);
  }catch(e){return failure(e)}
}
