'use client';
import {Check,ChevronDown,Plus,TrendingUp} from 'lucide-react';
import {useEffect,useState} from 'react';
import type {BrowseInfo} from '@/lib/guestBrowse';
import type {GuestQuick} from '@/lib/guestQuick';
import type {GuestProduct} from '@/lib/guestCatalog';
import {PackPrice,Price} from './GuestMoney';
import styles from './quickAdvice.module.css';

const day=(s:string)=>s.split('-').reverse().join('/');
const model=(p:GuestProduct)=>JSON.stringify([p.category,p.brand,p.model].map(s=>s.toLowerCase().replace(/\s+/g,'')));

// Si la pestaña queda abierta, retirar las referencias que vencieron incluso
// sin una búsqueda nueva. Al volver de suspensión se recalcula el tiempo.
function useDeadline(until:number|undefined){
  const [,update]=useState(0);
  useEffect(()=>{
    if(!until)return;
    const tick=()=>update(n=>n+1);
    let id:number;
    const schedule=()=>{
      const remaining=until-Date.now();
      if(remaining<=0)tick();
      else id=window.setTimeout(schedule,Math.min(2147483647,remaining+1));
    };
    schedule();
    document.addEventListener('visibilitychange',tick);
    return ()=>{window.clearTimeout(id);document.removeEventListener('visibilitychange',tick)};
  },[until]);
}

type Props={
  data:GuestQuick;featured?:BrowseInfo;
  catalog:Map<string,GuestProduct>;
  lines:{sku:string;cantidad:number}[];
  disabled:boolean;
  specific:boolean;
  add:(product:GuestProduct)=>void;
};
export function QuickAdvice({data,catalog,lines,disabled,add,specific,featured}:Props){
  const selected=new Set(lines.map(l=>l.sku));
  const available=(items:GuestProduct[])=>items.flatMap(p=>{
    const current=catalog.get(p.sku);
    return current?[current]:[];
  });
  const alternatives=data.alternatives.map(a=>({
    sku:a.sku,options:available(a.options).filter(p=>!selected.has(p.sku))
  })).filter(a=>a.options.length);
  // El fin de la ventana fue ayer en Buenos Aires. Al siguiente cambio de día
  // dejamos de afirmar que son los últimos catorce días.
  const until=Date.parse((featured??data).through+'T00:00:00-03:00')+2*86400000;
  useDeadline(until);
  const general=!specific&&!alternatives.length;
  const candidates=featured?featured.best??[]:general?data.top:[];
  const top=!alternatives.length&&Date.now()<until?available(candidates):[];
  const period=featured??data;
  const offered=new Set(top.map(model));
  for(const sku of selected){
    const current=catalog.get(sku);
    if(current)offered.add(model(current));
  }
  const more=general?available(data.more).filter(p=>!offered.has(model(p))):[];
  if(!top.length&&!more.length&&!alternatives.length)return null;

  function product(p:GuestProduct){
    const chosen=selected.has(p.sku);
    return <li key={p.sku} data-suggestion-sku={p.sku}>
      <div><strong>{p.description}</strong>
        <small>{p.sku}{p.step===10?' · De a 10':''}
          {p.cents!==undefined&&<> · <Price cents={p.cents} suffix=" c/u" inline/><PackPrice cents={p.cents} step={p.step}/></>}
        </small>
      </div>
      {chosen?<span><Check size={16}/>En carrito</span>:
        <button type="button" disabled={disabled} onClick={()=>add(p)}
          aria-label={'Agregar '+p.step+' de '+p.sku}><Plus size={15}/>{p.step===10?'Agregar 10':'Agregar'}</button>}
    </li>;
  }
  return <details className={styles.advice} data-quick-advice="" key={alternatives.map(a=>a.sku).join(',')} open={alternatives.length>0}>
    <summary><TrendingUp size={19} aria-hidden/>
      {alternatives.length?'Hay alternativas para artículos sin stock':featured&&top.length?'Más vendidos · 14 días':'Sugerencias de compra'}
      <ChevronDown size={17} aria-hidden/></summary>
    {alternatives.map(a=><section data-quick-section="alternatives" key={a.sku}>
      <h3>Alternativas para {a.sku}</h3>
      <p>Sin stock suficiente. Revisá el diseño y el precio de la alternativa. Si el original sigue en tu carrito, quitalo antes de continuar.</p>
      <ul>{a.options.map(product)}</ul>
    </section>)}
    {top.length>0&&<section data-quick-section="top">
      <h3>{featured?'Más vendidos en estos resultados':'Más vendidos · '+data.family}</h3>
      <p>Últimos 14 días completos{period.from&&period.through?' · '+day(period.from)+' al '+day(period.through):''}. Primero hasta tres por unidades, luego hasta dos más por facturación.</p>
      {period.partial&&<p>La disponibilidad pudo variar durante el período.</p>}
      <ol>{top.map(product)}</ol>
    </section>}
    {more.length>0&&<section data-quick-section="more">
      <h3>Completá tu surtido</h3>
      <p>Otros modelos disponibles en {data.family}.</p>
      <ul>{more.map(product)}</ul>
    </section>}
  </details>;
}

// No concede beneficios. El servidor vuelve a validar cuenta, precios y mínimo al revisar.
export function QuickProgress({amount,minimum,benefits=[]}:{
  amount:number;minimum?:number;benefits?:GuestQuick['benefits']
}){
  const next=benefits.filter(b=>b.targetCents>amount&&b.until>Date.now()).sort((a,b)=>a.targetCents-b.targetCents)[0];
  useDeadline(next?.until);
  if(!minimum&&!next)return null;
  return <div className={styles.progress} data-quick-progress="" aria-live="polite">
    {minimum!=null&&minimum>0&&<>
      <span>{amount<minimum?<>Te faltan <Price cents={minimum-amount} inline/> para el mínimo de primera compra.</>:
        'Alcanzaste el mínimo de primera compra.'}</span>
      <progress aria-label="Mínimo de primera compra" value={Math.min(minimum,amount)} max={minimum}/>
    </>}
    {next&&<span>{next.label} · Faltan <Price cents={next.targetCents-amount} inline/>. Sujeto a verificación.</span>}
  </div>;
}
