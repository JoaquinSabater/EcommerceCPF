'use client';
import GuestCheckout from '../GuestCheckout';
import {useGuestAccount,ExistingCustomer} from '../GuestAccount';
import {completeReview,erpEnabled,hasReceipt,needsStatus,pendingMessage,replicaEnabled,stockMessage,unavailableMessage,usedMessage} from '../accountRecovery168';
import {QuickProgress} from '../QuickAdvice';
import {Price,RateNotice} from '../GuestMoney';
import {pendingNotice,pendingRequest,type Progress} from '../pendingRequest';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight,ArrowUp,Check,CircleCheck,LockKeyhole,MessageCircle,Minus,Plus,Save,Trash2} from 'lucide-react';
import Combine from './Combine';
import styles from './selection.module.css';

type Item={sku:string;title:string;cantidad:number;unitCents:number};
type Draft={version:number;revision:number;account:boolean;signup:boolean;items:Item[];digital?:boolean;recoveryRequired?:boolean};
type Edit={sku:string;title:string;quantity:string;unitCents?:number;accepted?:number};
type Difference={sku:string;kind:'stock'|'price'|'step'|'unavailable';unitCents?:number;step?:number;offered?:number};
type Review={proof:string;expires:number;minimumCents:number;totalCents:number;canConfirm:boolean;
  lines:{sku:string;description?:string;cantidad:number;cents:number;subtotal:number}[]};
type Action='open'|'useAccount'|'login'|'verify'|'save'|'signup'|'review'|'confirm'|'recover';
const valid=(qty:string)=>/^[1-9]\d{0,3}$/.test(qty);
const tips:Record<string,string>={
  ERP_UNAVAILABLE:unavailableMessage,
  STOCK:stockMessage,
  CHECK:'No pudimos validar todos los datos. Revisá los códigos o consultanos por WhatsApp.',
  ACCOUNT:'Necesitás una cuenta habilitada para confirmar. Consultanos por WhatsApp.',
  LEGACY:'Encontramos un pedido anterior para revisar. Conservamos tu selección. Consultanos por WhatsApp antes de volver a confirmar.',
  MINIMUM:'Revisá el importe mínimo de compra.',
  CHANGED:'El pedido cambió. Volvé a revisarlo antes de confirmar.',
  EXPIRED:'La revisión venció. Volvé a revisar el pedido.',
  INVALID:'Verificá los códigos y las cantidades.',
  STALE:'Tu selección se actualizó en otra pantalla. Al recargar verás la última versión guardada.',
  GONE:'Este enlace no está disponible para tu sesión. Pedí uno nuevo en el chat de origen.',
  LIMIT:'Alcanzaste el límite de intentos. Volvé a intentarlo más tarde.'
};
const differenceText=(d:Difference,fixed=false)=>d.kind==='price'&&d.unitCents!=null?<>Nuevo precio por unidad de <Price cents={d.unitCents} inline/></>:
  fixed&&d.kind==='stock'?(d.offered===0?'Sin unidades disponibles.':d.offered?'Podés llevar hasta '+d.offered+' unidades.':'Stock insuficiente.'):
  fixed&&d.kind==='unavailable'?'Por ahora no disponible.':
  d.kind==='stock'?(d.offered===0?'Sin unidades para ofrecer. Quitalo o buscá otra opción.':d.offered?'Podés llevar hasta '+d.offered+' unidades.':'Stock insuficiente. Reducí la cantidad o quitá el artículo.'):
  d.kind==='step'?'Ahora se vende en múltiplos de '+d.step+'.':'Por ahora no disponible. Quitalo para continuar.';
const editable=(draft:Draft):Edit[]=>draft.items.map(row=>({...row,quantity:String(row.cantidad)}));

export default function Selection(){
  const link=useRef('');
  const viaErp=erpEnabled();
  const replica=replicaEnabled();
  const [checkout,showCheckout]=useState(false);
  const [pending,setPending]=useState(false);
  const [stage,setStage]=useState<Progress>();
  const running=useRef(false);
  const summary=useRef<HTMLElement>(null);
  const [below,setBelow]=useState(false);
  const [busy,setBusy]=useState(false);
  const [view,setView]=useState<'loading'|'login'|'draft'|'closed'|'failed'>('loading');
  const [draft,setDraft]=useState<Draft|null>(null);
  const [claimVersion,setClaimVersion]=useState<number>();
  // Hasta que el ERP admita edición sincronizada, respetar la selección
  // verificada y pedir otra por WhatsApp si hay que modificarla.
  const fixedSelection=replica&&!!draft?.account;
  const [rows,setRows]=useState<Edit[]>([]);
  const [dirty,setDirty]=useState(false);
  const [differences,setDifferences]=useState<Difference[]>([]);
  const [notice,setNotice]=useState('');
  const [alert,setAlert]=useState('');
  const [review,setReview]=useState<Review|null>(null);
  const [order,setOrder]=useState<number|null>(null);
  const [blocked,setBlocked]=useState<'stale'|'uncertain'|null>(null);
  const [lookup,find]=useState('');
  const existing=useGuestAccount(process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1',(signed,resume)=>{
    if(!signed){clear();setAlert('');setNotice('');setView('loading');void send('open');return}
    if(replica&&(view==='login'||resume)){showCheckout(false);clear();setView('loading');void send('open');return}
    if(!replica&&signed&&resume&&draft){
      showCheckout(false);
      void send('useAccount',{version:draft.version});
    }
  });
  const canResume=existing.enabled&&draft?.digital&&!draft.account&&!draft.signup;
  const resume=(cuit:string)=>{
    if(existing.active){showCheckout(false);void (replica?send('open'):send('useAccount',{version:draft?.version}))}
    else existing.enter(cuit);
  };

  function clear(){
    find('');
    setClaimVersion(undefined);setRows([]);setDraft(null);setDirty(false);setDifferences([]);setReview(null);setOrder(null);setBlocked(null);
  }
  function showDraft(data:Draft){
    find('');
    setClaimVersion(undefined);setView('draft');setDraft(data);setRows(editable(data));setDirty(false);
    setReview(null);setDifferences([]);setBlocked(null);
    if(replica&&data.account&&(data.recoveryRequired||blocked==='uncertain')){
      setBlocked('uncertain');setAlert(pendingMessage);
    }
  }
  async function send(action:Action,fields:Record<string,unknown>={}){
    if(running.current)return;
    if(viaErp&&blocked==='uncertain'&&action!==(fixedSelection?'recover':'open'))return;
    if(action==='recover'&&(!fixedSelection||blocked!=='uncertain'))return;
    if(fixedSelection&&action==='save')return;
    if(!link.current||location.hash!=='#'+link.current){clear();setView('closed');return}
    running.current=true;
    setBusy(true);setAlert('');setNotice('');
    try{
      const res=await fetch('/api/invitado/seleccion',{method:'POST',credentials:'same-origin',cache:'no-store',
        referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ref:link.current,action,...fields}),signal:AbortSignal.timeout(25000)});
      const data=await res.json();
      if(location.hash!=='#'+link.current)return;
      if(res.status===401){
        clear();setView('login');
        if(action==='login'||action==='verify')setAlert('No pudimos verificar tus datos. Revisalos antes de volver a intentar.');
        else if(action!=='open')setAlert('Tu sesión venció. Ingresá de nuevo para consultar el estado de la selección.');
        return;
      }
      if(res.status===404||data.code==='GONE'){clear();setView('closed');return}
      if(action==='recover'&&res.ok&&data?.state==='empty'&&data.canConfirm===false&&Object.keys(data).length===2){
        setReview(null);setBlocked(null);
        setNotice('No hay un pedido registrado. Volvé a revisar la selección antes de confirmar.');
        return;
      }
      if(action==='recover'&&(!res.ok||!hasReceipt(data))){
        setReview(null);setBlocked('uncertain');setAlert(data?.code==='USED'?usedMessage:pendingMessage);return;
      }
      if(!res.ok){
        setReview(null);
        if(replica&&(action==='useAccount'||action==='verify')&&data.code==='REVIEW'){
          clear();setView('failed');
          setAlert('Tenemos que revisar la vinculación con tu comercio. Conservá el enlace y consultanos por WhatsApp.');
          return;
        }
        if(replica&&action==='useAccount'&&(res.status>=500||data.code==='STALE')){
          clear();setView('failed');setAlert('Recargá el enlace para retomar la vinculación de tu cuenta.');return;
        }
        if(viaErp&&(needsStatus(res.status,data.code,action==='confirm')||blocked==='uncertain')){
          setBlocked('uncertain');setAlert(data.code==='USED'?usedMessage:pendingMessage);
          if(!draft)setView('failed');
          return;
        }
        if(viaErp&&data.code==='ERP_UNAVAILABLE'){
          if(!draft)setView('failed');
          setAlert(unavailableMessage);return;
        }
        if(viaErp&&action==='save'&&data.code==='CHANGED'&&rows.some(row=>row.accepted!=null)){
          // El importe aceptado ya no está vigente. Conservar los artículos y las cantidades.
          setRows(prior=>prior.map(row=>({...row,accepted:undefined})));setDifferences([]);
          setAlert('La selección volvió a cambiar. Guardá las cantidades y revisá el pedido para ver los precios vigentes.');
          return;
        }
        if(data.code==='USED'){
          setBlocked('uncertain');setAlert('Ya se procesó esta selección. Comprobá el pedido para ver el resultado.');return;
        }
        if(action==='confirm'&&res.status>=500)throw Error();
        if(res.status===409&&data.code==='DIFFERENCES'&&Array.isArray(data.differences)&&data.differences.length){
          setDifferences(data.differences);return;
        }
        if(data.code==='STALE')setBlocked('stale');
        if(view==='loading')setView('failed');
        setAlert(tips[data.code]??(res.status===429?tips.LIMIT:'No pudimos completar la operación. Volvé a intentarlo.'));
        return;
      }
      if(replica&&(action==='verify'||action==='open')&&data.verified===true&&
          Number.isSafeInteger(data.version)&&data.version>0&&Object.keys(data).length===2){
        clear();setClaimVersion(data.version);setView('login');return;
      }
      if(Number.isSafeInteger(data.orderId)&&data.orderId>0){
        clear();setPending(data.pending===true);setStage({stage:data.stage,totalLines:data.totalLines,convertedLines:data.convertedLines});setOrder(data.orderId);return;
      }
      if(action==='confirm')throw Error();
      if(action==='review'){
        find('');
        if(viaErp&&(!draft||!completeReview(data,draft.items)))throw Error();
        if(!Array.isArray(data.lines)||!data.proof||!data.lines.length||!Number.isSafeInteger(data.totalCents))throw Error();
        if(fixedSelection&&data.expires<=Date.now()){setReview(null);setAlert(tips.EXPIRED);return}
        setReview(data);setDifferences([]);return;
      }
      if(!Array.isArray(data.items)||!data.items.length||!Number.isSafeInteger(data.version))throw Error();
      showDraft(data);
      if(action==='save')setNotice('Cambios guardados.');
      if(!replica&&action==='open'&&blocked==='uncertain')setNotice('No hay un pedido registrado para esta selección. Revisala antes de confirmar.');
    }catch{
      setReview(null);
      if(viaErp&&(action==='confirm'||blocked==='uncertain')){
        setBlocked('uncertain');setAlert(pendingMessage);
        if(!draft)setView('failed');
      }else if(action==='confirm'){
        setBlocked('uncertain');setAlert('Perdimos la conexión al confirmar. Comprobá el pedido antes de volver a editar.');
      }else if(replica&&action==='useAccount'){
        clear();setView('failed');setAlert('Recargá el enlace para retomar la vinculación de tu cuenta.');
      }else if(action==='save'||action==='signup'||action==='useAccount'){
        setBlocked('stale');setAlert('No pudimos comprobar si se guardaron los cambios. Recargá la selección antes de continuar.');
      }else{
        if(view==='loading')setView('failed');
        setAlert('No pudimos conectarnos. Volvé a intentarlo.');
      }
    }finally{
      running.current=false;setBusy(false);window.scrollTo({top:0});
    }
  }

  useEffect(()=>{
    // En réplica, open sólo carga la selección y el bloqueo de un envío incierto.
    // El enlace sólo viaja en el cuerpo y nunca se copia al carrito ni al almacenamiento.
    const hash=location.hash;
    if(!/^#[0-9a-f]{64}$/.test(hash))setView('closed');
    else{link.current=hash.slice(1);void send('open')}
    const reload=()=>{link.current='';clear();location.reload()};
    const restore=(event:PageTransitionEvent)=>{if(event.persisted)reload()};
    const session=(event:StorageEvent)=>{if(event.key===null||event.key==='user')reload()};
    window.addEventListener('pageshow',restore);
    window.addEventListener('hashchange',reload);
    window.addEventListener('storage',session);
    return ()=>{
      window.removeEventListener('pageshow',restore);
      window.removeEventListener('hashchange',reload);
      window.removeEventListener('storage',session);
    };
    // Leer una sola vez por enlace. Los cambios de contenido llevan versión explícita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    const panel=summary.current;
    if(!panel||!draft){setBelow(false);return}
    // Volver sin cambiar el fragmento del enlace ni tapar el último control.
    const observe=new IntersectionObserver(([entry])=>setBelow(!entry.isIntersecting&&entry.boundingClientRect.bottom<=0));
    observe.observe(panel);
    return ()=>observe.disconnect();
  },[draft]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);

  function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const cuil=String(form.get('cuil')).replace(/[.\s-]/g,'');
    if(!/^\d{7,11}$/.test(cuil)){setAlert('Revisá el CUIT o DNI ingresado.');return}
    const password=String(form.get('password'));
    event.currentTarget.reset();
    void send('login',{cuil,password});
  }
  function change(next:Edit[]){
    if(busy||blocked||review||fixedSelection)return;
    setDirty(true);setAlert('');setNotice('');setRows(next);
  }
  function update(sku:string,changes:Partial<Edit>){
    change(rows.map(r=>r.sku===sku?{...r,...changes}:r));
  }
  function add(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const sku=String(new FormData(event.currentTarget).get('sku')).trim().toUpperCase();
    if(!/^[A-Z0-9]{7,30}$/.test(sku)||rows.some(r=>r.sku===sku)||rows.length>=250){
      setAlert('Usá un código válido que no esté en tu selección. El máximo es de 250 códigos.');return;
    }
    change([...rows,{sku,quantity:'1',title:'Artículo a verificar'}]);event.currentTarget.reset();
  }
  function merge(items:Array<{sku:string;cantidad:number}>){
    const counts=new Map(items.map(r=>[r.sku,String(r.cantidad)]));
    const known=new Set(rows.map(r=>r.sku));
    change([...rows.map(r=>({...r,quantity:counts.get(r.sku)??r.quantity})),
      ...items.filter(r=>!known.has(r.sku)).map(r=>({sku:r.sku,title:'Artículo a verificar',quantity:String(r.cantidad)}))]);
  }
  const invalid=rows.some(row=>!valid(row.quantity));
  const offers=new Map(differences.filter(d=>d.offered!=null).map(d=>[d.sku,d.offered!]));
  const adjusted=rows.map(r=>offers.has(r.sku)?{...r,quantity:String(Math.min(Number(r.quantity),offers.get(r.sku)!))}:r).filter(r=>r.quantity!=='0');
  const units=rows.reduce((sum,row)=>sum+Number(row.quantity),0);
  const total=review?.totalCents??(invalid||rows.some(row=>row.unitCents==null)?null:
    rows.reduce((sum,row)=>sum+Number(row.quantity)*(row.accepted??row.unitCents!),0));
  const version=draft?.version;
  function confirm(){
    if(!review||!review.canConfirm||review.totalCents<review.minimumCents||blocked||busy)return;
    if(fixedSelection&&review.expires<=Date.now()){setReview(null);setAlert(tips.EXPIRED);return}
    return send('confirm',{version,proof:review.proof,expires:review.expires,...(fixedSelection?{accepted:true}:{})});
  }
  // Buscar dentro del enlace verificado sin copiarlo al catálogo público.
  // El guardado, los importes y la conformidad siempre usan todas las líneas.
  const quick=process.env.NEXT_PUBLIC_GUEST_QUICK_V160==='1';
  const filterable=quick&&!review&&!blocked&&!differences.length&&!invalid&&rows.length>1;
  const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const tokens=fold(lookup.trim()).split(/\s+/);
  const visible=filterable&&lookup.trim()?rows.filter(r=>{
    const name=fold(r.sku+' '+r.title);
    return tokens.every(t=>name.includes(t));
  }):rows;
  const save=()=>send('save',{version,items:rows.map(r=>({sku:r.sku,cantidad:Number(r.quantity),
    ...(r.accepted!=null?{unitCents:r.accepted}:{})}))});
  const access=replica?<ExistingCustomer disabled={busy||!existing.ready} click={()=>existing.enter()}/>:<form onSubmit={login} className={styles.access}>
    <h2>Ingresá con tu cuenta</h2>
    <label>CUIT o DNI<input name="cuil" autoComplete="username" inputMode="numeric" maxLength={15} required/></label>
    <label>Contraseña<input name="password" type="password" autoComplete="current-password" required/></label>
    <button disabled={busy||dirty||!!blocked} className={styles.secondary}>Ingresar</button>
  </form>;

  if(checkout&&draft?.digital&&!draft.account)return <>{existing.dialog}<GuestCheckout
    onLogin={canResume?resume:undefined}
    basket={draft.items}
    request={async body=>{
      if(!link.current||location.hash!=='#'+link.current)throw Error('Selección vencida');
      const result=await pendingRequest({...body,ref:link.current,version:draft.version});
      if(body.action==='stockApply')showDraft({...draft,items:result.items,version:result.version});
      return result;
    }}
    onClose={()=>{showCheckout(false);void send('open')}}
    onDone={(id,next)=>{clear();setNotice('');setAlert('');setPending(true);setStage(next);setOrder(id);showCheckout(false)}}/></>;
  return <main className={styles.page}>
    {existing.dialog}
    <header><div className={styles.wrap}>
      <img alt="" src="/logo_orange_on_transparent.png" width={38} height={38}/>
      <strong>cellphonefree</strong><span><MessageCircle size={17}/> WhatsApp</span>
      {existing.active&&existing.button(busy||dirty||!!blocked)}
    </div></header>
    <div className={styles.wrap} aria-busy={busy}>
      {alert&&<p className={styles.alert} role="alert">{alert}</p>}
      {notice&&<p className={styles.success} role="status">{notice}</p>}
      {order?<section className={styles.center} role="status">
        <CircleCheck size={44}/><h1>{pending?'Pedido preliminar':'Pedido recibido'} · Nº {order}</h1>
        <p>{pending?pendingNotice(stage):replica?'Registramos tu pedido preliminar. No se realizó ningún cobro.':
          'Registramos tu pedido preliminar. Todavía no se reservó mercadería ni se realizó un cobro.'}</p>
        {pending&&process.env.NEXT_PUBLIC_GUEST_NOTICES_V163==='1'&&
          (stage?.stage==='pending'?<small>Al habilitar tu cuenta, revisá el correo para crear tu contraseña.</small>:
            ['approved','partial','processed'].includes(stage?.stage??'')&&<a href="/invitado/activar">Consultar Mis pedidos</a>)}
      </section>:view==='loading'?<p className={styles.center} role="status">Consultando tu selección…</p>:
      view==='closed'?<section className={styles.center}><LockKeyhole size={34}/><h1>Enlace no disponible</h1><p>{tips.GONE}</p></section>:
      view==='failed'?<button disabled={busy} className={styles.secondary} onClick={()=>send('open')}>
        {blocked==='uncertain'?'Comprobar mi pedido':'Recargar selección'}</button>:
      view==='login'?<section className={styles.locked}>
        <h1>Tu selección de WhatsApp</h1>
        <p>Para ver los artículos y los precios, verificá tu identidad.</p>
        <div className={styles.accessGrid}>
          {replica&&claimVersion&&existing.active?<div className={styles.access}>
            <h2>Continuá con tu cuenta</h2>
            <p>Vamos a comprobar que la selección corresponda a tu comercio.</p>
            <button disabled={busy||!existing.ready} className={styles.primary}
              onClick={()=>send('useAccount',{version:claimVersion})}>Usar mi cuenta</button>
            <button disabled={busy} className={styles.secondary}
              onClick={()=>{setClaimVersion(undefined);setAlert('')}}>Verificar otro código</button>
          </div>:<form className={styles.access} onSubmit={e=>{
            e.preventDefault();const code=String(new FormData(e.currentTarget).get('code'));
            e.currentTarget.reset();void send('verify',{code});
          }}>
            <h2>{replica&&existing.active?'Código de vinculación':'Usá el código del chat'}</h2>
            {replica&&<p>{existing.active?'Pedí por WhatsApp el código para vincular tu cuenta. El código de invitado no sirve para este paso.':
              'Si ya sos cliente, ingresá primero a tu cuenta. Si sos invitado, usá el código del chat.'}</p>}
            <label>Código de WhatsApp<input name="code" placeholder="8 dígitos" type="text" inputMode="numeric"
              autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required/></label>
            <button disabled={busy||(replica&&!existing.ready)} className={styles.primary}>Verificar código</button>
          </form>}
          {(!replica||!existing.active)&&access}
        </div>
      </section>:draft&&<>
        <div className={styles.title}>
          <h1>{review?'Revisá tu pedido':'Tu selección'}</h1>
          <p>Cotización de WhatsApp · Revisión {draft.revision}</p>
        </div>
        <div className={styles.columns}>
          <aside ref={summary} tabIndex={-1} className={styles.summary} aria-label="Resumen">
            <h2>{review?'Total a confirmar':dirty?'Subtotal estimado':differences.length?'Subtotal anterior':'Subtotal'}</h2>
            <strong aria-live="polite">{total===null?'Por verificar':<Price cents={total}/>}</strong>
            <p>{rows.length} {rows.length===1?'código':'códigos'}{!invalid&&' · '+units+(units===1?' unidad':' unidades')}</p>
            <RateNotice refreshKey={review?.expires??'draft-'+draft.version}/>
            {quick&&draft.digital&&!draft.account&&!review&&!blocked&&!differences.length&&total!==null&&
              <QuickProgress amount={total} minimum={20000}/>}
            {blocked?<button className={styles.primary} disabled={busy} onClick={()=>blocked==='uncertain'&&fixedSelection?send('recover',{version}):send('open')}>
              {blocked==='uncertain'?'Comprobar mi pedido':'Recargar selección'}</button>:
            review?<>
              <p>Envío aparte. Confirmar genera un pedido preliminar sin cobro{fixedSelection?'':' ni reserva de stock'}.</p>
              {review.totalCents<review.minimumCents&&<p className={styles.alert}>Te faltan <Price cents={review.minimumCents-review.totalCents} inline/> para el mínimo.</p>}
              {!review.canConfirm&&(!viaErp||review.totalCents>=review.minimumCents)&&<p>La confirmación está deshabilitada.</p>}
              <button className={styles.primary} disabled={busy||!review.canConfirm||review.totalCents<review.minimumCents}
                onClick={confirm}>Confirmar pedido<Check size={18}/></button>
              <button disabled={busy} className={styles.secondary} onClick={()=>setReview(null)}>{fixedSelection?'Volver a la selección':'Volver a editar'}</button>
            </>:dirty?<>
              <p role="status">{invalid?'Ingresá cantidades enteras de 1 a 9999.':'Cambios sin guardar'}</p>
              <button className={styles.primary} disabled={busy||invalid} onClick={save}><Save size={17}/>Guardar cambios</button>
              <button className={styles.secondary} disabled={busy} onClick={()=>{showDraft(draft);setAlert('')}}>Descartar cambios</button>
            </>:draft.account?<>
              <button className={styles.primary} disabled={busy} onClick={()=>send('review',{version})}>Revisar pedido<ArrowRight size={18}/></button>
              <p>{fixedSelection?'Para modificar la selección, pedinos un nuevo enlace por WhatsApp.':
                differences.length?'Resolvé los cambios indicados para actualizar el importe.':'Al revisar, verificamos precios y disponibilidad. El envío se calcula aparte.'}</p>
            </>:replica&&existing.active&&!canResume?<p>Este enlace corresponde a un invitado. Pedinos por WhatsApp un enlace asociado a tu cuenta.</p>:<>
              {canResume&&<ExistingCustomer disabled={busy||!existing.ready} click={()=>resume('')}/>}
              {!(canResume&&existing.active)&&draft.digital&&process.env.NEXT_PUBLIC_GUEST_PENDING_V158==='1'&&
                <button className={styles.primary} disabled={busy} onClick={()=>showCheckout(true)}>Comprar como invitado</button>}
              {canResume&&existing.active?<p>Verificaremos que esta selección corresponda a tu cuenta. Para cambiar de cuenta, cerrá la sesión desde el ícono de arriba.</p>:draft.signup?<p className={styles.success} role="status">{draft.digital
                ?'Alta solicitada. Conservamos tu selección mientras verificamos tus datos. Cuando tu cuenta esté habilitada, ingresá para revisar y confirmar el pedido.'
                :'Alta solicitada. Cuando te habiliten, ingresá con tu cuenta.'}</p>:<>
                <p>{draft.digital&&process.env.NEXT_PUBLIC_GUEST_PENDING_V158==='1'
                  ?'Podés dejar el pedido pendiente de aprobación o solicitar solo el alta.'
                  :'Para confirmar necesitás una cuenta habilitada. Pedir el alta conserva tu selección.'}</p>
                <button className={styles.primary} disabled={busy} onClick={()=>send('signup',{version})}>Solicitar alta</button>
              </>}
              {!replica&&!canResume&&access}
            </>}
          </aside>
          <section className={styles.list} aria-label="Artículos de la selección">
            {differences.length>0&&<div role="alert" className={styles.issueList}>
              <h2>Revisá estos cambios</h2>
              <ul>{differences.map(d=><li key={d.sku+d.kind}><b>{d.sku}</b> · {differenceText(d,fixedSelection)}</li>)}</ul>
              {!fixedSelection&&!!offers.size&&adjusted.length>0&&!dirty&&<button className={styles.secondary} disabled={busy||!!blocked}
                onClick={()=>change(adjusted)}>Aplicar cantidades disponibles</button>}
              <p>{fixedSelection?'Consultanos por WhatsApp para actualizar la selección y volver a revisarla.':
                'Conservamos los demás artículos. Guardá los cambios y volvé a revisar.'}</p>
            </div>}
            {!fixedSelection&&draft.account&&!blocked&&!review&&!dirty&&!differences.length&&<Combine busy={busy} items={draft.items} apply={merge}/>}
            {!fixedSelection&&draft.account&&!blocked&&!review&&!differences.length&&<form className={styles.add} onSubmit={add}>
              <input aria-label="Código de artículo" name="sku" type="text" maxLength={30} placeholder="Código de artículo" required/>
              <button className={styles.secondary} disabled={busy||rows.length>=250}><Plus size={16}/>Agregar</button>
            </form>}
            {filterable&&<div className={styles.lookup}>
              <input type="search" aria-label="Buscar en la selección" placeholder="Buscar modelo o código" value={lookup}
                maxLength={120} onChange={e=>find(e.target.value)}/>
              {lookup.trim()&&<p role="status">{visible.length} de {rows.length} artículos. El resumen incluye el pedido completo.</p>}
            </div>}
            {visible.map(row=>{
              const quote=review?.lines.find(line=>line.sku===row.sku);
              const issues=differences.filter(d=>row.sku===d.sku);
              const cents=quote?.cents??row.accepted??row.unitCents;
              const quantity=Number(row.quantity);
              const available=valid(row.quantity);
              return <article key={row.sku} data-sku={row.sku} className={issues.length?styles.changed:undefined}>
                <div className={styles.product}>
                  <h3>{quote?.description||row.title||row.sku}</h3>
                  <span>{row.sku}</span>
                </div>
                <div className={styles.amount}>
                  <b>{quote?<Price cents={quote.subtotal}/>:available&&cents!=null?<Price cents={quantity*cents}/>:'Por verificar'}</b>
                  <small>{cents!=null?<Price cents={cents} suffix=" c/u"/>:'Precio al guardar'}</small>
                </div>
                {quote||fixedSelection?<p>{quote?.cantidad??quantity} {(quote?.cantidad??quantity)===1?'unidad':'unidades'}</p>:
                <fieldset className={styles.editor} disabled={busy||!!blocked||!!review}>
                  <button disabled={!available||quantity<=1} aria-label={'Restar '+row.sku} onClick={()=>update(row.sku,{quantity:String(quantity-1)})}><Minus size={16}/></button>
                  <input aria-label={'Cantidad de '+row.sku} type="text" inputMode="numeric" value={row.quantity} aria-invalid={!available}
                    onFocus={e=>e.currentTarget.select()} onChange={e=>update(row.sku,{quantity:e.target.value})}/>
                  <button disabled={!available||quantity>=9999} aria-label={'Sumar '+row.sku} onClick={()=>update(row.sku,{quantity:String(quantity+1)})}><Plus size={16}/></button>
                  <button disabled={rows.length===1} aria-label={'Quitar '+row.sku} onClick={()=>change(rows.filter(r=>row.sku!==r.sku))}><Trash2 size={17}/></button>
                </fieldset>}
                {issues.map(d=><div className={styles.problem} key={d.kind}>
                  {!fixedSelection&&d.kind==='price'&&d.unitCents!=null?
                    <button disabled={busy||!!blocked||row.accepted===d.unitCents} className={styles.secondary}
                      aria-label={'Aceptar precio de '+row.sku} onClick={()=>update(row.sku,{accepted:d.unitCents})}>
                      {row.accepted===d.unitCents?'Precio aceptado':<Price cents={d.unitCents} inline prefix="Aceptar " suffix=" c/u"/>}
                    </button>:differenceText(d,fixedSelection)}
                </div>)}
              </article>
            })}
          </section>
        </div>
        {below&&<button className={styles.jump} aria-label="Ver resumen" onClick={()=>{
          summary.current?.focus({preventScroll:true});window.scrollTo({top:0});
        }}>
          <ArrowUp size={17}/>Ver resumen
          <span>{dirty?'Sin guardar':total==null?'Por verificar':<Price cents={total}/>}</span>
        </button>}
      </>}
    </div>
  </main>;
}
