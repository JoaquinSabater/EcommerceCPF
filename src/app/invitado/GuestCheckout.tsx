'use client';

import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,Check,ClipboardList,MapPin,PencilLine,Store,Truck} from 'lucide-react';
import {guestInvalidFields,guestLimits,normalizeGuestProfile,type GuestProfile} from '@/lib/guestRegistration';
import {bridgeConfirmRejected,expectedStock,type Progress} from './pendingRequest';
import {useGuestCatalogs} from './useGuestCatalogs';
import {Price,RateNotice} from './GuestMoney';
import StockReview,{type StockPlan} from './StockReview';
import css from './guestCheckout.module.css';
import {ExistingCustomer} from './GuestAccount';

type Props={
  bridge?:boolean;
  basket:{sku:string;cantidad:number}[];
  request:(body:Record<string,unknown>)=>Promise<unknown>;
  onClose:()=>void;
  onLogin?:(cuit:string)=>void;
  onDone:(orderId:number,progress?:Progress)=>void;
};
type Field=Exclude<keyof GuestProfile,'province'|'city'>;
type Choice='provincia_id'|'localidad_id'|'condicion_iva_id';
const order:Field[]=['business','cuit','condicion_iva_id','nombre','apellido','contact','phone','email',
  'address','provincia_id','localidad_id','zip'];
type Review={
  lines:{sku:string;title:string;cantidad:number;unitCents:number}[];
  totalCents:number;minimumCents:number;proof:string;expires:number;ivaLabel:string;
};
type Action='guestReview'|'guestConfirm'|'guestStatus';
const initial:GuestProfile={business:'',cuit:'',contact:'',phone:'',email:'',address:'',city:'',province:'',zip:'',
  nombre:'',apellido:'',provincia_id:0,localidad_id:0,condicion_iva_id:0};
const labels:Record<Field,string>={
  business:'Razón social',cuit:'CUIT',contact:'Contacto comercial',phone:'Teléfono',
  email:'Correo electrónico',address:'Calle y número',localidad_id:'Localidad',provincia_id:'Provincia',zip:'Código postal',
  nombre:'Nombre',apellido:'Apellido',condicion_iva_id:'Condición frente al IVA'
};
const hints:Partial<Record<Field,string>>={
  cuit:'11 dígitos, con o sin guiones.',phone:'Incluí el código de área.',address:'Agregá piso y departamento si corresponde.'
};
const correct:Record<Field,string>={
  business:'Ingresá la razón social de tu comercio.',cuit:'Revisá los 11 dígitos del CUIT.',
  contact:'Ingresá el contacto comercial.',phone:'Revisá el número y el código de área.',
  email:'Revisá la dirección de correo.',address:'Ingresá el domicilio de entrega.',localidad_id:'Elegí una localidad.',
  nombre:'Ingresá tu nombre.',apellido:'Ingresá tu apellido.',condicion_iva_id:'Elegí tu condición frente al IVA.',
  provincia_id:'Elegí una provincia.',zip:'Usá 4 dígitos o el código postal argentino de 8 caracteres.'
};
const bridgeMessages:Record<string,string>={
  ACCESS:'No pudimos verificar tu sesión. Consultanos por WhatsApp antes de continuar.',
  STOCK:'Cambió la disponibilidad. Revisá las cantidades antes de volver a confirmar.',
  LIST:'La lista de precios requiere verificación. Volvé al carrito para actualizarla.',
  TEMPORARY:'No se pudo comprobar la disponibilidad del servicio. Volvé a intentar la revisión más tarde.'
};
const messages:Record<string,ReactNode>={
  INVALID:'No pudimos verificar los datos. Revisá la ficha y los artículos del carrito.',
  MINIMUM:<>El mínimo para la primera compra es de <Price cents={20000} inline short/> en mercadería. Volvé al carrito para completar el pedido.</>,
  ACCOUNT:'Necesitamos comprobar los datos de tu cuenta. Consultanos por WhatsApp antes de continuar.',
  LEGACY:'Hay un pedido anterior que debemos revisar. Consultanos por WhatsApp antes de volver a confirmar.',
  CHANGED:'Hay cambios en los datos o la selección. Revisá la ficha, los productos y los precios antes de confirmar.',
  STALE:'Hay cambios en tu selección. Volvé al carrito y actualizala antes de continuar.',
  EXPIRED:'Venció la revisión. Volvé a revisar los productos y precios antes de confirmar.',
  CHECK:'Necesitamos verificar tu solicitud. Contactanos por WhatsApp.',
  LOGIN:'Venció tu sesión. Volvé a abrir la selección para verificarla.',
  OFF:'La compra como invitado está deshabilitada por el momento.',
  GONE:'La selección ya no está disponible. Volvé a abrirla desde el chat de origen.',
  LIMIT:'Alcanzaste el límite de intentos. Probá de nuevo más tarde.'
};
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
function isReview(value:unknown):value is Review{
  const r=value as Partial<Review>|null;
  if(!r||!Array.isArray(r.lines)||!r.lines.length||r.lines.length>250||
    !positive(r.totalCents)||r.minimumCents!==20000||!positive(r.expires)||
    typeof r.proof!=='string'||!r.proof.trim()||typeof r.ivaLabel!=='string'||!r.ivaLabel.trim())return false;
  const codes=new Set<string>();
  let sum=0;
  for(const l of r.lines){
    if(!l||typeof l.sku!=='string'||!/^[A-Z0-9]{7,30}$/.test(l.sku)||codes.has(l.sku)||
      typeof l.title!=='string'||!l.title.trim()||!positive(l.cantidad)||l.cantidad>9999||!positive(l.unitCents))return false;
    codes.add(l.sku);
    sum+=l.cantidad*l.unitCents;
  }
  return sum===r.totalCents;
}

export default function GuestCheckout({request,onClose,onDone,basket,onLogin,bridge=false}:Props){
  const enabled=process.env.NEXT_PUBLIC_GUEST_STOCK_V162==='1';
  const [plan,setPlan]=useState<StockPlan|null>(null);
  const [checking,setChecking]=useState(enabled);
  const [stockProblem,setProblem]=useState('');
  const initialRequest=useRef(request);
  const [profile,setProfile]=useState<GuestProfile>(initial);
  const {provincias,iva,localidades,error:catalogError,retry}=useGuestCatalogs(profile.provincia_id);
  const [invalid,setInvalid]=useState<Field[]>([]);
  const [addressConfirmed,confirmAddress]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const [review,setReview]=useState<Review|null>(null);
  const [accepted,accept]=useState(false);
  const [notice,notify]=useState<ReactNode>('');
  const [uncertain,hold]=useState(false);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const alive=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const alert=useRef<HTMLDivElement>(null);
  const form=useRef<HTMLFormElement>(null);
  const phase=uncertain?'status':review?'review':'profile';

  async function inspect(send:Props['request'],changed=false,complete=false){
    setChecking(true);setProblem('');setPlan(null);
    try{
      const snapshot=await send({action:'stockReview'}) as StockPlan;
      if(!alive.current)return;
      if(snapshot.issues.length||complete&&snapshot.suggestions.length){setPlan(snapshot);notify('')}
      else if(complete)notify('No encontramos opciones adicionales para esta selección. Agregá otro artículo en el carrito o consultanos por WhatsApp.');
      else if(changed)notify(messages.CHANGED);
    }catch(e){
      const code=(e as {code?:string})?.code;
      setProblem(code==='USED'?'Ya recibimos este pedido. Volvé al carrito y consultá el estado.':
        code==='STALE'?'La selección cambió. Volvé al carrito y revisá los cambios.':
        'No pudimos verificar las cantidades. Tu selección sigue guardada.');
    }finally{if(alive.current)setChecking(false)}
  }
  useEffect(()=>{
    if(!enabled)return;
    const id=window.setTimeout(()=>{void inspect(initialRequest.current)},0);
    return ()=>window.clearTimeout(id);
    // Una revisión al abrir. Una edición nunca debe reiniciar el formulario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[enabled]);
  async function apply(quantities:number[],extra:string){
    if(lock.current||!plan)return;
    lock.current=true;setBusy(true);
    try{
      const check=bridge?{expected:expectedStock(basket,plan,quantities,extra)}:{};
      await request({action:'stockApply',proof:plan.proof,expires:plan.expires,quantities,extra,...check});
      if(alive.current){setPlan(null);edit('Ajustes guardados. Revisá los artículos y el importe antes de confirmar.')}
    }catch(e){
      if(!alive.current)return;
      const code=(e as {code?:string})?.code;
      if(code==='CHANGED'||code==='EXPIRED')await inspect(request,true);
      else setProblem('No pudimos comprobar el ajuste. Volvé al carrito para recuperar tu selección.');
    }finally{lock.current=false;if(alive.current)setBusy(false)}
  }

  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false};
  },[]);
  useEffect(()=>{
    if(notice)alert.current?.focus();
    else heading.current?.focus({preventScroll:true});
    window.scrollTo({top:0});
  },[phase,notice]);
  useEffect(()=>{
    if(!review||busy)return;
    const id=window.setTimeout(()=>{
      setReview(null);accept(false);notify(messages.EXPIRED);
    },Math.max(0,review.expires-Date.now()));
    return ()=>window.clearTimeout(id);
  },[review,busy]);
  useEffect(()=>{
    if(!uncertain&&!busy)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[uncertain,busy]);

  function update(key:Field,value:string){
    const id=Number(value);
    const province=key==='provincia_id'?provincias.find(p=>p.id===id):undefined;
    const city=key==='localidad_id'?localidades.find(c=>c.id===id):undefined;
    if(key==='provincia_id'){
      setProfile(p=>({...p,provincia_id:province?.id??0,province:province?.nombre??'',localidad_id:0,city:''}));
    }else if(key==='localidad_id'){
      setProfile(p=>({...p,localidad_id:city?.id??0,city:city?.nombre??''}));
    }else if(key==='condicion_iva_id'){
      setProfile(p=>({...p,condicion_iva_id:iva.find(i=>i.id===id)?.id??0}));
    }else setProfile(p=>({...p,[key]:value}));
    setInvalid(keys=>keys.filter(k=>k!==key&&!(key==='provincia_id'&&k==='localidad_id')));
    if(['address','localidad_id','provincia_id','zip'].includes(key)){
      confirmAddress(false);
      setAttempted(false);
    }
  }
  function choice(key:Choice){
    const rows=key==='provincia_id'?provincias:key==='localidad_id'?localidades:iva;
    const placeholder=key==='localidad_id'&&!profile.provincia_id?'Elegí primero la provincia':
      !rows.length?(catalogError?'Sin datos disponibles':'Cargando…'):
      key==='provincia_id'?'Elegí una provincia':key==='localidad_id'?'Elegí una localidad':'Elegí tu condición';
    return <select id={'guest-'+key} name={key} value={profile[key]||''} required disabled={!rows.length}
        aria-invalid={invalid.includes(key)} aria-describedby={invalid.includes(key)?'guest-'+key+'-hint':undefined}
        onChange={e=>update(key,e.currentTarget.value)}>
      <option value="">{placeholder}</option>
      {rows.map(r=><option key={r.id} value={r.id}>
        {'descripcion' in r?r.descripcion:r.nombre}{'codigopostal' in r&&r.codigopostal?' · CP '+r.codigopostal:''}
      </option>)}
    </select>;
  }
  function field(key:Field){
    const error=invalid.includes(key);
    const id='guest-'+key;
    return <div className={css.field}>
      <label htmlFor={id}>{labels[key]}</label>
      {key==='provincia_id'||key==='localidad_id'||key==='condicion_iva_id'?choice(key):
        <input id={id} name={key} value={profile[key]} required aria-invalid={error}
          aria-describedby={error||hints[key]?id+'-hint':undefined}
          type={key==='email'?'email':key==='phone'?'tel':'text'} maxLength={guestLimits[key]}
          inputMode={key==='cuit'?'numeric':undefined} autoComplete="off" onChange={e=>update(key,e.currentTarget.value)}/>}
      {(error||hints[key])&&<small id={id+'-hint'} className={error?css.invalid:undefined}>{error?correct[key]:hints[key]}</small>}
    </div>;
  }
  function summary(key:Field){
    if(key==='provincia_id')return profile.province;
    if(key==='localidad_id')return profile.city;
    if(key==='condicion_iva_id')return review?.ivaLabel;
    return profile[key];
  }
  function edit(message:ReactNode=''){
    setReview(null);accept(false);notify(message);
  }
  async function run(action:Action){
    if(lock.current||uncertain!==(action==='guestStatus'))return;
    const data=normalizeGuestProfile(profile);
    if(action!=='guestStatus'&&(!data||!addressConfirmed))return;
    if(action==='guestConfirm'){
      if(!review||!accepted||review.totalCents<review.minimumCents)return;
      if(review.expires<=Date.now()){edit(messages.EXPIRED);return}
    }
    lock.current=true;setBusy(true);notify('');
    try{
      const body=action==='guestStatus'?{action}:action==='guestReview'?{action,profile:data}:
        {action,profile:data,proof:review!.proof,expires:review!.expires,accepted:true};
      const result=await request(body);
      if(!alive.current)return;
      const orderId=(result as {orderId?:unknown}|null)?.orderId;
      if(positive(orderId)){
        setProfile(initial);setReview(null);accept(false);onDone(orderId,result as Progress);return;
      }
      if(action==='guestStatus'&&orderId===null){
        hold(false);edit('No encontramos un pedido registrado. Revisá la selección antes de volver a confirmar.');return;
      }
      if(action!=='guestReview'||!data||!isReview(result))throw Error();
      if(bridge){
        const selected=new Map(basket.map(item=>[item.sku,item.cantidad]));
        if(selected.size!==result.lines.length||result.lines.some(line=>selected.get(line.sku)!==line.cantidad)){
          edit('La revisión no coincide con tu selección. Volvé al carrito y comprobá las cantidades.');return;
        }
      }
      if(result.expires<=Date.now()){edit(messages.EXPIRED);return}
      if(result.ivaLabel!==iva.find(i=>i.id===data.condicion_iva_id)?.descripcion){
        edit('Cambió la condición de IVA. Recargá la página y revisá tus datos antes de continuar.');return;
      }
      setProfile(data);setReview(result);accept(false);
    }catch(e){
      if(!alive.current)return;
      const code=(e as {code?:string}|null)?.code;
      if(bridge&&(action==='guestStatus'||code==='REVIEW'||code==='USED'||
        (action==='guestConfirm'&&!bridgeConfirmRejected(code)))){
        hold(true);
        edit(action==='guestStatus'
          ?'No pudimos confirmar si tu pedido quedó registrado. Consultanos por WhatsApp antes de hacer otro pedido.'
          :'Necesitamos comprobar si el pedido se registró. Verificá el envío para evitar duplicarlo.');
        return;
      }
      if(bridge&&code&&Object.hasOwn(bridgeMessages,code)){edit(bridgeMessages[code]);return}
      if(enabled&&code==='CHANGED'&&action!=='guestStatus'){
        edit();await inspect(request,true);return;
      }
      const reason=code==='ACCOUNT'&&onLogin
        ?'Necesitamos verificar la cuenta. Si ya sos cliente, ingresá con tu contraseña. Si no podés ingresar, consultá a tu vendedor. Conservamos tu pedido.'
        :code&&Object.hasOwn(messages,code)?messages[code]:undefined;
      if(action==='guestStatus'||code==='USED'||(action==='guestConfirm'&&!reason)){
        hold(true);edit(action==='guestStatus'?
          'Todavía no pudimos verificar el envío. Intentá nuevamente o consultanos por WhatsApp antes de armar otro pedido.':
          'Necesitamos comprobar si el pedido se registró. Verificá el envío para evitar duplicarlo.');
      }else edit(reason??'No pudimos revisar el pedido. Verificá tu conexión y volvé a intentarlo.');
    }finally{
      lock.current=false;
      if(alive.current)setBusy(false);
    }
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const invalid=guestInvalidFields(profile).map(k=>k==='city'?'localidad_id':k==='province'?'provincia_id':k);
    const errors=order.filter(k=>invalid.includes(k));
    setInvalid(errors);setAttempted(true);
    if(errors.length||!addressConfirmed){
      const first=form.current?.elements.namedItem(errors[0]??'addressConfirmed');
      if(first instanceof HTMLElement)first.focus();
      return;
    }
    void run('guestReview');
  }
  const missing=review?Math.max(0,review.minimumCents-review.totalCents):0;
  const units=review?.lines.reduce((sum,l)=>sum+l.cantidad,0);
  if(checking||stockProblem||plan)return <main className={css.page}>
    <header className={css.bar}><div className={css.wrap}><b>cellphonefree</b><span>Compra mayorista</span></div></header>
    <div className={css.wrap}>
      {checking?<p className={css.notice} role="status">Verificando las cantidades…</p>:
        stockProblem?<div className={css.notice} role="alert">{stockProblem}
          <button type="button" className={css.back} onClick={onClose}>Volver al carrito</button></div>:
        plan&&<StockReview key={plan.proof} plan={plan} busy={busy} basket={basket} back={onClose} apply={apply}/>}
    </div>
  </main>;
  return <main className={css.page}>
    <header className={css.bar}>
      <div className={css.wrap}>
        <img alt="" src="/logo_orange_on_transparent.png" width={38} height={38}/>
        <b>cellphonefree</b>
        <span>Compra mayorista</span>
      </div>
    </header>
    <div className={css.wrap}>
      {!uncertain&&<button className={css.back} disabled={busy} onClick={onClose}>
        <ArrowLeft size={17} aria-hidden/>Volver al carrito
      </button>}
      <div className={css.heading}>
        <div className={css.step}>{uncertain?'Estado del envío':review?'Paso 2 de 2 · Confirmación':'Paso 1 de 2 · Compra como invitado'}</div>
        <h1 ref={heading} tabIndex={-1}>{uncertain?'Verificá tu pedido':review?'Revisá tu pedido':'Datos para tu pedido'}</h1>
        {!uncertain&&<p>{review?'Revisá tus datos, los modelos, las cantidades y los precios antes de enviar el pedido.':
          'Completá los datos de tu comercio y de entrega. Podés continuar sin crear una contraseña.'}</p>}
      </div>
      {onLogin&&!uncertain&&<ExistingCustomer disabled={busy} click={()=>onLogin(profile.cuit)}/>}
      {notice&&<div className={css.notice} role="alert" ref={alert} tabIndex={-1}>{notice}</div>}
      {uncertain?<button className={css.primary} disabled={busy} onClick={()=>run('guestStatus')}>
        {busy?'Verificando…':'Verificar envío'}
      </button>:review?
      <div className={css.grid}>
        <div className={css.review}>
        <section className={css.card} aria-labelledby="guest-profile">
          <h2 id="guest-profile"><Store size={21} aria-hidden/>Datos del comercio y de entrega</h2>
          <dl className={css.details}>
            {order.map(key=><div key={key}><dt>{labels[key]}</dt><dd>{summary(key)}</dd></div>)}
          </dl>
          <button className={css.link} disabled={busy} onClick={()=>edit()}><PencilLine size={16} aria-hidden/>Corregir datos</button>
        </section>
        <section className={css.card} aria-labelledby="guest-lines">
          <h2 id="guest-lines"><ClipboardList aria-hidden size={21}/>Artículos del pedido</h2>
          <p>{review.lines.length} {review.lines.length===1?'código':'códigos'} · {units} {units===1?'unidad':'unidades'}</p>
          <ul className={css.items}>
            {review.lines.map(l=><li key={l.sku} data-sku={l.sku}>
              <div><b>{l.title}</b><small>{l.sku}</small></div>
              <div className={css.price}>
                <span><Price cents={l.unitCents} prefix={l.cantidad+' × '}/></span>
                <b><Price cents={l.cantidad*l.unitCents}/></b>
              </div>
            </li>)}
          </ul>
        </section>
        </div>
        <aside className={css.panel} aria-label="Resumen del pedido">
          <div className={css.total}><span>Mercadería</span><b><Price cents={review.totalCents}/></b></div>
          <RateNotice refreshKey={review.expires}/>
          <p>Mínimo de compra <Price cents={review.minimumCents} inline short/> en mercadería.</p>
          {missing>0&&<div className={css.notice} role="alert">Te faltan <Price cents={missing} inline/> para llegar al mínimo. Volvé al carrito para agregar productos.
            {enabled&&<button type="button" className={css.link} onClick={()=>void inspect(request,false,true)}>Ver opciones para completar el mínimo</button>}</div>}
          <div className={css.shipping}><Truck size={20} aria-hidden/>Envío a cotizar por separado</div>
          <p>El pedido quedará pendiente de validación por Administración y Ventas. En este paso no se cobra ni se reserva stock.</p>
          <label className={css.check}>
            <input type="checkbox" name="accepted" checked={accepted} disabled={busy||missing>0}
              onChange={e=>accept(e.currentTarget.checked)}/>
            <span>Confirmo mis datos, los artículos, las cantidades y los precios. Entiendo que el envío se cotiza aparte.</span>
          </label>
          <button className={css.primary} disabled={!accepted||busy||missing>0} onClick={()=>run('guestConfirm')}>
            {busy?'Verificando…':'Confirmar pedido'}<Check size={19} aria-hidden/>
          </button>
        </aside>
      </div>:
      <form ref={form} onSubmit={submit} className={css.grid} autoComplete="off" noValidate>
        <fieldset className={css.card} disabled={busy} aria-labelledby="guest-business">
          <h2 id="guest-business"><Store size={21} aria-hidden/>Tu comercio</h2>
          {field('business')}{field('cuit')}{field('condicion_iva_id')}
          <div className={css.names}>{field('nombre')}{field('apellido')}</div>
          {field('contact')}{field('phone')}{field('email')}
        </fieldset>
        <fieldset className={css.card} disabled={busy} aria-labelledby="guest-delivery">
          <h2 id="guest-delivery"><MapPin size={21} aria-hidden/>Entrega</h2>
          {field('address')}{field('provincia_id')}
          <div className={css.location}>{field('localidad_id')}{field('zip')}</div>
          {catalogError&&<div role="alert" className={css.notice}>
            <p>{catalogError}</p>
            <button type="button" className={css.link} onClick={retry}>Volver a cargar</button>
          </div>}
          <label className={css.check}>
            <input type="checkbox" name="addressConfirmed" checked={addressConfirmed} required
              aria-invalid={attempted&&!addressConfirmed} aria-describedby={attempted&&!addressConfirmed?'guest-check':undefined}
              onChange={e=>confirmAddress(e.currentTarget.checked)}/>
            <span>Confirmo que este es el domicilio de entrega.</span>
          </label>
          {attempted&&!addressConfirmed&&<small id="guest-check" className={css.invalid} role="alert">Confirmá el domicilio para continuar.</small>}
          <div className={css.rules}>
            <b>Primera compra desde <Price cents={20000} inline short/> en mercadería</b>
            <RateNotice refreshKey="profile"/>
            <p>El envío se cotiza aparte. En el siguiente paso vas a ver los precios y la disponibilidad actualizados.</p>
          </div>
          <button className={css.primary} type="submit" disabled={busy||!!catalogError||!provincias.length||!!profile.provincia_id&&!localidades.length}>{busy?'Revisando…':'Revisar pedido'}<ArrowRight size={18} aria-hidden/></button>
        </fieldset>
      </form>}
    </div>
  </main>;
}
