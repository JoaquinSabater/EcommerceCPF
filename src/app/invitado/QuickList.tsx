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
    const key=p.designKey?JSON.stringify([p.category,p.designKey]):p.sku;
    const group=groups.get(key);
    if(group)group.push(p);
    else groups.set(key,[p]);
  }
  const list=Array.from(groups);
  // Solo ordenar las copias de la lista corta. Los paneles paginados reciben
  // los modelos en orden desde el servidor y respetan los cortes de página.
  if(alphabet){
    for(const [,variants] of list)variants.sort(compareVariant);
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
    <h3 className={styles.disclosure} data-quick-design={first.designKey||first.sku}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}>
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

export default function QuickList({rows,lines,controls,inspect,nested,alphabet}:Props){
  const sorted=!!alphabet&&!nested;
  const groups=useMemo(()=>groupByDesign(rows,sorted),[rows,sorted]);
  const quantities=new Map(lines.map(line=>[line.sku,line.cantidad]));
  return <div className={styles.list}>
    {groups.map(([key,variants])=>{
      const first=variants[0];
      const photo=variants.find(p=>p.image)?.image;
      const body=<>
        <div className={styles.labels} aria-hidden="true">
          <span>Modelo y código</span><span>Por unidad</span><span>Cantidad</span><span>Subtotal</span>
        </div>
        {variants.map(p=>{
          const qty=quantities.get(p.sku)??0;
          const model=p.brand+' '+p.model;
          const subtotal=qty===0?'—':qty%p.step!==0?'A revisar':
            p.cents===undefined?'Al ingresar':<Price cents={qty*p.cents}/>;
          return <div key={p.sku} className={styles.variant} data-quick-sku={p.sku} data-picked={qty>0}>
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
