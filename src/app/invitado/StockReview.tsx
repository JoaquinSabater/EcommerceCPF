'use client';
import {useState} from 'react';
import {Price,RateNotice} from './GuestMoney';
import styles from './stockReview.module.css';

type Issue={sku:string;requested:number;offered:number;step:number;unitCents?:number;title?:string;kind:string};
type Item={sku:string;title:string;unitCents:number;step:number;forSku?:string};
export type StockPlan={issues:Issue[];suggestions:Item[];proof:string;expires:number;totalCents:number;minimumCents:number;limit:number;lines:number};
type Props={plan:StockPlan;busy:boolean;basket:{sku:string;cantidad:number}[];apply:(quantities:number[],extra:string)=>void;back:()=>void};

export default function StockReview({plan,busy,basket,apply,back}:Props){
  const [values,edit]=useState(()=>plan.issues.map(c=>String(c.offered)));
  const [extra,pick]=useState('');
  const quantities=values.map(Number);
  const invalid=plan.issues.map((c,i)=>!/^\d{1,4}$/.test(values[i])||quantities[i]>c.offered||quantities[i]%c.step!==0);
  const known=new Set(basket.map(b=>b.sku));
  const remaining=plan.lines-quantities.filter(n=>!n).length;
  const options=plan.suggestions.filter(row=>!plan.issues.some(i=>i.sku===row.sku));
  const gap=plan.minimumCents-plan.totalCents;
  if(gap>0)options.sort((a,b)=>Number(b.step*b.unitCents===gap)-Number(a.step*a.unitCents===gap));
  const option=options.find(r=>r.sku===extra);
  const count=remaining+(option&&!known.has(option.sku)?1:0);
  const total=plan.totalCents+plan.issues.reduce((sum,c,i)=>sum+(quantities[i]-c.offered)*(c.unitCents??0),0)+(option?option.unitCents*option.step:0);
  const missing=Math.max(0,plan.minimumCents-total);
  return <section className={styles.box} data-stock-review="">
    <h1>{plan.issues.length?'Revisá las cantidades':'Completá tu pedido'}</h1>
    <p>Conservamos el resto de tu selección. Podés ajustar cada cantidad antes de continuar.</p>
    <RateNotice/>
    {plan.issues.map((c,i)=><div key={c.sku} className={styles.row} data-issue={c.sku}>
      <div><strong>{c.title||c.sku}</strong>
        {c.title&&<small>{c.sku}</small>}
        <div>Pediste {c.requested} · {c.offered?'Podés llevar hasta '+c.offered:c.kind==='unavailable'?'No disponible para este pedido':c.kind==='step'?'Revisá el múltiplo de venta':'Sin unidades para ofrecer'}</div>
        {c.step>1&&<small>Se vende de a {c.step}</small>}
        {invalid[i]&&<small role="alert">Elegí entre 0 y {c.offered} en múltiplos de {c.step}.</small>}
      </div>
      {c.offered?<label>Cantidad<input inputMode="numeric" aria-label={'Ajustar '+c.sku} disabled={busy} maxLength={4}
        value={values[i]} onChange={e=>{const v=e.currentTarget.value;edit(a=>a.map((x,j)=>j===i?v:x))}}/></label>:<strong>Quitar</strong>}
    </div>)}
    {!invalid.some(Boolean)&&<div aria-live="polite" className={styles.balance}>
      <div><b>Subtotal propuesto</b><b><Price cents={total}/></b></div>
      {missing>0?<p>Te faltan <Price cents={missing} inline/> para el mínimo de primera compra.</p>:<p>Alcanzaste el mínimo de primera compra.</p>}
    </div>}
    {options.length>0&&<fieldset disabled={busy}><legend>Opcional · Elegí un complemento</legend>
      {options.map(o=><label className={styles.option} key={o.sku} data-suggestion={o.sku}>
        <input type="radio" name="extra" checked={o.sku===extra} onChange={()=>pick(o.sku)}/>
        <span>Sumar {o.step} × {o.title}<small>{o.sku}{o.forSku?' · Alternativa para '+o.forSku:''}</small>
          <Price cents={o.unitCents*o.step} inline/></span>
      </label>)}
      <label className={styles.option}><input type="radio" name="extra" checked={!extra} onChange={()=>pick('')}/>Sin agregar mercadería</label>
    </fieldset>}
    {count>plan.limit&&<p role="alert">El límite es de {plan.limit} códigos. Quitá un código para incorporar otro.</p>}
    {!count&&<p role="alert">Tu selección quedaría vacía. Elegí otra opción o volvé al carrito.</p>}
    <button className={styles.main} type="button" disabled={busy||!count||count>plan.limit||invalid.some(Boolean)||(!plan.issues.length&&!extra)}
      onClick={()=>apply(quantities,extra)}>Aplicar ajustes</button>
    <button type="button" disabled={busy} onClick={back}>Volver sin aplicar</button>
    <small>Los ajustes se guardan en la selección. El stock se vuelve a verificar al confirmar.</small>
  </section>;
}
