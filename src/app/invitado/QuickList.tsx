'use client';
import {useId,useMemo,useState,type ReactNode} from 'react';
import {Check,ChevronDown,Expand,Package} from 'lucide-react';
import {commercialName,compareDesign,compareVariant} from '@/lib/guestAlphabet';
import type {GuestProduct} from '@/lib/guestCatalog';
import {PackPrice,Price} from './GuestMoney';
import styles from './quickList.module.css';

type Props={
  nested?:boolean;
  alphabet?:boolean;
  rows:GuestProduct[];
  lines:{sku:string;cantidad:number}[];
  controls:(p:GuestProduct,qty:number)=>ReactNode;
  inspect:(p:GuestProduct,button:HTMLButtonElement)=>void;
};

function groupByDesign(rows:GuestProduct[],alphabet:boolean){
  const groups=new Map<string,GuestProduct[]>();
  for(const p of rows){
    // Sin clave de diseño no se deben unir ítems distintos por compartir un título.
    const key=p.designKey?JSON.stringify([p.category,p.designKey]):p.sku;
    const group=groups.get(key);
    if(group)group.push(p);
    else groups.set(key,[p]);
  }
  const list=Array.from(groups);
  // Ordenar las copias de cada diseño, también en el catálogo sin índice.
  // La vista de fichas sigue usando las filas originales en el orden comercial.
  for(const [,variants] of list)variants.sort(compareVariant);
  if(alphabet){
    list.sort(([a,[x]],[b,[y]])=>compareDesign(
      {key:a,title:x.title,category:x.category},{key:b,title:y.title,category:y.category}
    ));
  }
  return list;
}

export function DesignPhoto({src}:{src?:string|null}){
  const [failed,setFailed]=useState(false);
  return <span className={styles.photo}>
    {src&&!failed?<img alt="" src={src} width={60} height={60} loading="lazy"
      decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:
      <Package size={26} aria-label="Sin foto"/>}
  </span>;
}

function ShortDesign({first,photo,count,children}:{
  first:GuestProduct;photo?:string|null;count:number;children:ReactNode;
}){
  const [open,setOpen]=useState(true);
  const id=useId();
  const title=first.title.trim();
  const name=commercialName(title);
  const number=title.slice(0,title.length-name.length).match(/\d+/)?.[0];
  return <section className={styles.group} aria-label={first.category+' · '+first.title}>
    <h3 className={styles.disclosure}>
      <button type="button" data-quick-design={first.designKey||first.sku}
        aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>
        <DesignPhoto key={photo} src={photo}/>
        <span className={styles.title}>
          <strong>{name}</strong>
          <small>{number&&'Diseño '+number+' · '}{first.category}</small>
        </span>
        <span className={styles.count}>{count} {count===1?'variante':'variantes'}</span>
        <ChevronDown size={20} aria-hidden/>
      </button>
    </h3>
    {/* Enter recorre solo las filas abiertas. Las cantidades viven en el carrito. */}
    <div id={id} hidden={!open}>{open&&children}</div>
  </section>;
}

type ModelProps=Pick<Props,'controls'|'inspect'> & {
  variants:GuestProduct[];
  quantities:ReadonlyMap<string,number>;
};

function DesignModels({variants,quantities,controls,inspect}:ModelProps){
  const [selected,select]=useState('');
  // La lista ya viene ordenada. Cada SKU cuenta una sola vez, incluso A20/A30.
  const brands=useMemo(()=>{
    const counts=new Map([['',variants.length]]);
    for(const p of variants)counts.set(p.brand,(counts.get(p.brand)??0)+1);
    return counts;
  },[variants]);
  const active=brands.has(selected)?selected:'';
  const visible=active?variants.filter(p=>p.brand===active):variants;
  return <>
    {brands.size>2&&<div className={styles.brands} role="group"
      aria-label={'Mostrar por marca en '+commercialName(variants[0].title)}>
      {Array.from(brands,([brand,count])=><button key={brand} type="button"
        data-quick-brand={brand} aria-pressed={brand===active} onClick={()=>select(brand)}>
        <span>{brand||'Todas'}</span> <span className={styles.badge}>{count}</span>
      </button>)}
    </div>}
    <div className={styles.labels} aria-hidden="true">
      <span>N.º</span><span>Modelo y código</span><span>Por unidad</span><span>Cantidad</span><span>Subtotal</span>
    </div>
    {visible.map((p,i)=>{
      const qty=quantities.get(p.sku)??0;
      const model=p.brand+' '+p.model;
      const subtotal=qty===0?'—':qty%p.step!==0?'A revisar':
        p.cents===undefined?'Al ingresar':<Price cents={qty*p.cents}/>;
      return <div key={p.sku} className={styles.variant} data-quick-sku={p.sku} data-picked={qty>0}>
        <span className={styles.number} data-quick-number={i+1}>{i+1}</span>
        <div className={styles.identity}>
          {p.images?<button type="button" aria-label={'Ver detalle '+p.sku} aria-haspopup="dialog"
            onClick={e=>inspect(p,e.currentTarget)}><span>{model}</span><Expand size={14} aria-hidden/></button>:
            <strong>{model}</strong>}
          <span className={styles.meta}>{p.sku} · {p.step===10?'De a 10':'Por unidad'}</span>
        </div>
        <div className={styles.price}>
          {p.cents===undefined?'Al ingresar':<>
            <Price cents={p.cents} suffix=" c/u"/>
            <PackPrice cents={p.cents} step={p.step}/>
          </>}
        </div>
        <div className={styles.controls}>{controls(p,qty)}</div>
        <div className={styles.total}>
          {qty>0&&<Check size={15} aria-label="En tu carrito" strokeWidth={3}/>}
          <span data-quick-subtotal="">{subtotal}</span>
        </div>
      </div>;
    })}
  </>;
}

export default function QuickList({rows,lines,controls,inspect,nested,alphabet}:Props){
  const sorted=!!alphabet&&!nested;
  const groups=useMemo(()=>groupByDesign(rows,sorted),[rows,sorted]);
  const quantities=new Map(lines.map(line=>[line.sku,line.cantidad]));
  return <div className={styles.list}>
    {groups.map(([key,variants])=>{
      const first=variants[0];
      const photo=variants.find(p=>p.image)?.image;
      const body=<DesignModels variants={variants} quantities={quantities} controls={controls} inspect={inspect}/>;
      if(sorted)return <ShortDesign key={key} first={first} photo={photo} count={variants.length}>{body}</ShortDesign>;
      return <section key={key} className={nested?undefined:styles.group} aria-label={first.category+' · '+first.title}>
        {!nested&&<div className={styles.heading} data-quick-design={first.designKey||first.sku}>
          <DesignPhoto key={photo} src={photo}/>
          <div>
            <span>{first.category}</span>
            <h3>{first.title}</h3>
          </div>
        </div>}
        {body}
      </section>;
    })}
  </div>;
}
