'use client';
import {useId,type ReactNode} from 'react';
import {ChevronDown,ChevronUp,X} from 'lucide-react';
import type {BrowseInfo} from '@/lib/guestBrowse';
import {DesignPhoto} from './QuickList';
import styles from './designBrowser.module.css';

type Choice={brand:string;model:string;expanded:string};
export const clearChoice:Choice={brand:'',model:'',expanded:''};
type Props={info:BrowseInfo;choice:Choice;change:(choice:Choice)=>void;waiting:boolean};
export function FilterBar({info,choice,change,waiting}:Props){
  const {brand,model}=choice;
  const field=(name:string,all:string,value:string,options:string[],set:(s:string)=>void)=>
    <label>{name}
      <select value={value} onChange={e=>set(e.target.value)} disabled={waiting||!options.length&&!value}>
        <option value="">{all}</option>
        {value&&!options.includes(value)&&<option value={value}>{value} · sin resultados</option>}
        {options.map(v=><option key={v} value={v}>{v}</option>)}
      </select>
    </label>;
  return <div className={styles.filters} role="group" aria-label="Filtrar modelos">
    {field('Marca','Todas',brand,info.brands,v=>change({...clearChoice,brand:v}))}
    {field('Modelo','Todos',model,info.models,v=>change({...clearChoice,brand,model:v}))}
    {(brand||model)&&<button type="button" onClick={()=>change(clearChoice)} className={styles.clear}>
      <X size={14}/>Limpiar marca y modelo
    </button>}
  </div>;
}
const shortDate=(d:string)=>d.split('-').slice(1).reverse().join('/');
export function BrowseSummary({info,shown,grouped}:{info:BrowseInfo;shown:number;grouped:boolean}){
  const {total,designs,from,through}=info;
  return <div className={styles.summary} data-browse-total={total}>
    <strong>{grouped||shown>=total?'':shown+' de '}{total} {total===1?'variante':'variantes'} · {designs.length} {designs.length===1?'diseño':'diseños'}</strong>
    {info.ranked&&<details className={styles.method}>
      <summary>Orden comercial · 14 días</summary>
      <p>Del {shortDate(from)} al {shortDate(through)}. En cada grupo de cinco se priorizan tres referencias por unidades vendidas y dos por facturación. Los artículos sin ventas verificadas quedan al final.</p>
      {info.caution&&<p>Hay ventas concentradas en pocos compradores.</p>}
      {info.partial&&<p>Algunos artículos tuvieron disponibilidad parcial o sin confirmar.</p>}
    </details>}
  </div>;
}

export function DesignBrowser({info,choice,change,waiting,children,more,next}:Props&{
  children:ReactNode;more:boolean;next:()=>void;
}){
  const prefix=useId();
  const close=(id:string)=>{
    change({...choice,expanded:''});
    document.getElementById(id)?.focus({preventScroll:true});
    document.getElementById(id)?.scrollIntoView({block:'nearest'});
  };
  return <div className={styles.list} aria-busy={waiting}>
    {info.designs.map(d=>{
      const open=choice.expanded===d.key;
      const id=prefix+d.key;
      return <section key={d.key} className={styles.group} data-open={open}>
        <button className={styles.toggle} type="button" data-quick-design={d.key} aria-expanded={open}
          id={id} aria-controls={id+'-panel'} onClick={()=>change({...choice,expanded:open?'':d.key})}>
          <DesignPhoto key={d.image} src={d.image}/>
          <span className={styles.title}><small>{d.category}</small><strong>{d.title}</strong></span>
          <span className={styles.count}>{d.count} {d.count===1?'variante':'variantes'}</span>
          {open?<ChevronUp size={20}/>:<ChevronDown size={20}/>}
        </button>
        <div id={id+'-panel'} hidden={!open} aria-labelledby={id}>
          {open&&(waiting?<div className={styles.loading} role="status">Cargando modelos…</div>:<>
            {children}
            {more&&<button type="button" className="more" onClick={next}>Ver más modelos</button>}
            <button type="button" className={styles.close} onClick={()=>close(id)}>Cerrar modelos <ChevronUp size={16}/></button>
          </>)}
        </div>
      </section>;
    })}
  </div>;
}
