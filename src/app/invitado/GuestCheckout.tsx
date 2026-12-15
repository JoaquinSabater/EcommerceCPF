'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,ArrowRight,Check,ClipboardList,MapPin,PencilLine,Store,Truck} from 'lucide-react';
import {guestInvalidFields,guestLimits,guestProvinces,normalizeGuestProfile,type GuestProfile} from '@/lib/guestRegistration';
import type {Progress} from './pendingRequest';
import css from './guestCheckout.module.css';

type Props={
  request:(body:Record<string,unknown>)=>Promise<unknown>;
  onClose:()=>void;
  onDone:(orderId:number,progress?:Progress)=>void;
};
type Field=keyof GuestProfile;
type Review={
  lines:{sku:string;title:string;cantidad:number;unitCents:number}[];
  totalCents:number;minimumCents:number;proof:string;expires:number;
};
type Action='guestReview'|'guestConfirm'|'guestStatus';
const initial:GuestProfile={business:'',cuit:'',contact:'',phone:'',email:'',address:'',city:'',province:'',zip:''};
const labels:Record<Field,string>={
  business:'Razón social',cuit:'CUIT',contact:'Nombre y apellido de contacto',phone:'Teléfono',
  email:'Correo electrónico',address:'Calle y número',city:'Localidad',province:'Provincia',zip:'Código postal'
};
const hints:Partial<Record<Field,string>>={
  cuit:'11 dígitos, con o sin guiones.',phone:'Incluí el código de área.',address:'Agregá piso y departamento si corresponde.'
};
const correct:Record<Field,string>={
  business:'Ingresá la razón social de tu comercio.',cuit:'Revisá los 11 dígitos del CUIT.',
  contact:'Ingresá el nombre de la persona de contacto.',phone:'Revisá el número y el código de área.',
  email:'Revisá la dirección de correo.',address:'Ingresá el domicilio de entrega.',city:'Ingresá la localidad.',
  province:'Elegí una provincia.',zip:'Usá 4 dígitos o el código postal argentino de 8 caracteres.'
};
const messages:Record<string,string>={
  INVALID:'No pudimos verificar los datos. Revisá la ficha y los artículos del carrito.',
  MINIMUM:'El mínimo para la primera compra es de USD 200 en mercadería. Volvé al carrito para completar el pedido.',
  ACCOUNT:'Necesitamos comprobar los datos de tu cuenta. Consultanos por WhatsApp antes de continuar.',
  CHANGED:'Cambió un precio, producto o cantidad disponible. Volvé al carrito y revisá la selección.',
  STALE:'Hay cambios en tu selección. Volvé al carrito y actualizala antes de continuar.',
  EXPIRED:'Venció la revisión. Volvé a revisar los productos y precios antes de confirmar.',
  CHECK:'Necesitamos verificar tu solicitud. Contactanos por WhatsApp.',
  LOGIN:'Venció tu sesión. Volvé a abrir la selección para verificarla.',
  OFF:'La compra como invitado está deshabilitada por el momento.',
  GONE:'La selección ya no está disponible. Volvé a abrirla desde el chat de origen.',
  LIMIT:'Alcanzaste el límite de intentos. Probá de nuevo más tarde.'
};
const money=(n:number)=>'USD '+(n/100).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:2});
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
function isReview(value:unknown):value is Review{
  const r=value as Partial<Review>|null;
  if(!r||!Array.isArray(r.lines)||!r.lines.length||r.lines.length>250||
    !positive(r.totalCents)||r.minimumCents!==20000||!positive(r.expires)||
    typeof r.proof!=='string'||!r.proof.trim())return false;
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

export default function GuestCheckout({request,onClose,onDone}:Props){
  const [profile,setProfile]=useState<GuestProfile>(initial);
  const [invalid,setInvalid]=useState<Field[]>([]);
  const [addressConfirmed,confirmAddress]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const [review,setReview]=useState<Review|null>(null);
  const [accepted,accept]=useState(false);
  const [notice,notify]=useState('');
  const [uncertain,hold]=useState(false);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const alive=useRef(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const alert=useRef<HTMLDivElement>(null);
  const form=useRef<HTMLFormElement>(null);
  const phase=uncertain?'status':review?'review':'profile';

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
    setProfile(p=>({...p,[key]:value}));
    setInvalid(keys=>keys.filter(k=>k!==key));
    if(['address','city','province','zip'].includes(key)){
      confirmAddress(false);
      setAttempted(false);
    }
  }
  function field(key:Field){
    const error=invalid.includes(key);
    const id='guest-'+key;
    const common={id,name:key,value:profile[key],required:true,'aria-invalid':error,
      'aria-describedby':error||hints[key]?id+'-hint':undefined};
    return <div className={css.field}>
      <label htmlFor={id}>{labels[key]}</label>
      {key==='province'?
        <select {...common} onChange={e=>update(key,e.currentTarget.value)}>
          <option value="">Elegí una provincia</option>
          {guestProvinces.map(p=><option key={p} value={p}>{p}</option>)}
        </select>:
        <input {...common} type={key==='email'?'email':key==='phone'?'tel':'text'} maxLength={guestLimits[key]}
          inputMode={key==='cuit'?'numeric':undefined} autoComplete="off" onChange={e=>update(key,e.currentTarget.value)}/>}
      {(error||hints[key])&&<small id={id+'-hint'} className={error?css.invalid:undefined}>{error?correct[key]:hints[key]}</small>}
    </div>;
  }
  function edit(message=''){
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
      if(action!=='guestReview'||!isReview(result))throw Error();
      if(result.expires<=Date.now()){edit(messages.EXPIRED);return}
      setReview(result);accept(false);
    }catch(e){
      if(!alive.current)return;
      const code=(e as {code?:string}|null)?.code;
      const reason=code&&Object.hasOwn(messages,code)?messages[code]:undefined;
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
    const errors=guestInvalidFields(profile);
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
        {!uncertain&&<p>{review?'Revisá los modelos, las cantidades y los precios antes de enviar el pedido.':
          'Completá los datos de tu comercio y de entrega. Podés continuar sin crear una contraseña.'}</p>}
      </div>
      {notice&&<div className={css.notice} role="alert" ref={alert} tabIndex={-1}>{notice}</div>}
      {uncertain?<button className={css.primary} disabled={busy} onClick={()=>run('guestStatus')}>
        {busy?'Verificando…':'Verificar envío'}
      </button>:review?
      <div className={css.grid}>
        <section className={css.card} aria-labelledby="guest-lines">
          <h2 id="guest-lines"><ClipboardList aria-hidden size={21}/>Artículos del pedido</h2>
          <p>{review.lines.length} {review.lines.length===1?'código':'códigos'} · {units} {units===1?'unidad':'unidades'}</p>
          <ul className={css.items}>
            {review.lines.map(l=><li key={l.sku}>
              <div><b>{l.title}</b><small>{l.sku}</small></div>
              <div className={css.price}>{l.cantidad} × {money(l.unitCents)}<b>{money(l.cantidad*l.unitCents)}</b></div>
            </li>)}
          </ul>
        </section>
        <aside className={css.panel} aria-label="Resumen del pedido">
          <div className={css.total}><span>Mercadería</span><b>{money(review.totalCents)}</b></div>
          <p>Mínimo de compra USD 200 en mercadería.</p>
          {missing>0&&<div className={css.notice} role="alert">Te faltan {money(missing)} para llegar al mínimo. Volvé al carrito para agregar productos.</div>}
          <div className={css.shipping}><Truck size={20} aria-hidden/>Envío a cotizar por separado</div>
          <button className={css.link} disabled={busy} onClick={()=>edit()}><PencilLine size={16} aria-hidden/>Corregir datos</button>
          <p>El pedido quedará pendiente de validación por Administración y Ventas. En este paso no se cobra ni se reserva stock.</p>
          <label className={css.check}>
            <input type="checkbox" name="accepted" checked={accepted} disabled={busy||missing>0}
              onChange={e=>accept(e.currentTarget.checked)}/>
            <span>Confirmo los artículos, las cantidades y los precios. Entiendo que el envío se cotiza aparte.</span>
          </label>
          <button className={css.primary} disabled={!accepted||busy||missing>0} onClick={()=>run('guestConfirm')}>
            {busy?'Verificando…':'Confirmar pedido'}<Check size={19} aria-hidden/>
          </button>
        </aside>
      </div>:
      <form ref={form} onSubmit={submit} className={css.grid} autoComplete="off" noValidate>
        <fieldset className={css.card} disabled={busy} aria-labelledby="guest-business">
          <h2 id="guest-business"><Store size={21} aria-hidden/>Tu comercio</h2>
          {field('business')}{field('cuit')}{field('contact')}{field('phone')}{field('email')}
        </fieldset>
        <fieldset className={css.card} disabled={busy} aria-labelledby="guest-delivery">
          <h2 id="guest-delivery"><MapPin size={21} aria-hidden/>Entrega</h2>
          {field('address')}{field('province')}
          <div className={css.location}>{field('city')}{field('zip')}</div>
          <label className={css.check}>
            <input type="checkbox" name="addressConfirmed" checked={addressConfirmed} required
              aria-invalid={attempted&&!addressConfirmed} aria-describedby={attempted&&!addressConfirmed?'guest-check':undefined}
              onChange={e=>confirmAddress(e.currentTarget.checked)}/>
            <span>Confirmo que este es el domicilio de entrega.</span>
          </label>
          {attempted&&!addressConfirmed&&<small id="guest-check" className={css.invalid} role="alert">Confirmá el domicilio para continuar.</small>}
          <div className={css.rules}>
            <b>Primera compra desde USD 200 en mercadería</b>
            <p>El envío se cotiza aparte. En el siguiente paso vas a ver los precios y la disponibilidad actualizados.</p>
          </div>
          <button className={css.primary} type="submit" disabled={busy}>{busy?'Revisando…':'Revisar pedido'}<ArrowRight size={18} aria-hidden/></button>
        </fieldset>
      </form>}
    </div>
  </main>;
}
