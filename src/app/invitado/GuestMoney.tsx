'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {RefreshCw} from 'lucide-react';
import {arsCents,validExchange,type Exchange} from '@/lib/guestExchange';
import styles from './guestMoney.module.css';

type Snapshot={rate:Exchange|null;loading:boolean};
const Currency=createContext<(Snapshot&{refresh:()=>void})|null>(null);
const date=new Intl.DateTimeFormat('es-AR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',
  hourCycle:'h23',timeZone:'America/Argentina/Buenos_Aires'});

// Hay un único valor para toda la pantalla. Una respuesta vieja nunca reemplaza
// a una nueva y la cotización no forma parte del carrito ni viaja al confirmar.
export function ExchangeProvider({active,children}:{active:boolean;children:ReactNode}){
  const [state,update]=useState<Snapshot>({rate:null,loading:true});
  const pending=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    if(!active)return;
    pending.current?.abort();
    const request=new AbortController();
    pending.current=request;
    update({rate:null,loading:true});
    let rate:Exchange|null=null;
    try{
      const res=await fetch('/api/invitado/cotizacion',{cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',redirect:'error',
        signal:AbortSignal.any([request.signal,AbortSignal.timeout(7000)])});
      const value:unknown=res.ok?await res.json():null;
      if(validExchange(value))rate=value;
    }catch{/* Las compras siguen cotizadas en USD. */}
    if(!request.signal.aborted&&pending.current===request){
      pending.current=null;
      update({rate,loading:false});
    }
  },[active]);
  useEffect(()=>()=>pending.current?.abort(),[active]);
  useEffect(()=>{
    const rate=state.rate;
    if(!rate)return;
    const check=()=>{
      if(!validExchange(rate))update(prev=>prev.rate===rate?{rate:null,loading:false}:prev);
    };
    const id=window.setTimeout(check,Math.max(0,rate.checkedAt+300000-Date.now())+1);
    document.addEventListener('visibilitychange',check);
    return ()=>{window.clearTimeout(id);document.removeEventListener('visibilitychange',check)};
  },[state.rate]);
  return <Currency.Provider value={active?{...state,refresh}:null}>{children}</Currency.Provider>;
}

// Evitar errores de coma flotante y separadores que dependen del navegador.
function number(cents:number,short=false){
  const whole=Math.floor(cents/100).toString().replace(/\B(?=(\d{3})+(?!\d))/g,'.');
  const fraction=cents%100;
  return short&&!fraction?whole:whole+','+String(fraction).padStart(2,'0');
}
type PriceProps={cents:number;inline?:boolean;short?:boolean;prefix?:string;suffix?:string};
export function Price({cents,inline=false,short=false,prefix='',suffix=''}:PriceProps){
  const fx=useContext(Currency);
  if(!Number.isSafeInteger(cents)||cents<0)return <>A verificar</>;
  const usd='USD '+number(cents,short);
  if(!fx)return <>{prefix}{usd}{suffix}</>;
  const ars=fx.rate&&validExchange(fx.rate)?arsCents(cents,fx.rate.rateCents):null;
  return <span className={inline?styles.inline:styles.pair}>
    <span>{prefix}<span data-usd="">{usd}</span>{suffix}</span>
    {ars!==null&&<span className={styles.ars}>{inline?' (':''}
      {!inline&&prefix.includes('×')?prefix:''}<span data-ars="">ARS {number(ars,true)}</span>{inline?')':''}
    </span>}
  </span>;
}

export function PackPrice({cents,step}:{cents:number;step:number}){
  const fx=useContext(Currency);
  if(!fx||step!==10)return null;
  return <span className={styles.pack} data-pack-price="">Por 10 · <Price cents={10*cents} inline/></span>;
}

// Se consulta al entrar en una pantalla con precios y al pasar a una revisión
// distinta. El visitante también puede pedir una lectura nueva sin perder su pedido.
export function RateNotice({refreshKey}:{refreshKey?:string|number}){
  const fx=useContext(Currency);
  const refresh=fx?.refresh;
  useEffect(()=>{refresh?.()},[refresh,refreshKey]);
  if(!fx)return null;
  const current=fx.rate&&validExchange(fx.rate)?fx.rate:null;
  return <div className={styles.notice} data-rate-notice="">
    <div aria-live="polite">{fx.loading?'Consultando cotización…':current?
      <><span>USD 1 = ARS {number(current.rateCents,true)}</span> · Registro {current.recorded.slice(0,10).split('-').reverse().join('/')}
        <br/>Consulta {date.format(current.checkedAt)} (hora argentina). Pesos de referencia. El cambio se confirma al pagar.</>:
      'Equivalente en pesos no disponible. Se mantienen los precios en USD.'}</div>
    <button aria-label="Actualizar cotización" title="Actualizar cotización" type="button" disabled={fx.loading}
      onClick={fx.refresh}><RefreshCw size={16} aria-hidden/></button>
  </div>;
}
