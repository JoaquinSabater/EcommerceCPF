'use client';

import {useEffect,useState} from 'react';
import styles from './selection.module.css';

type Line={sku:string;cantidad:number};
type Resolution='local'|'wa'|'sum';
type Local={cartId:string;items:Line[];until:number};

// El visitante puede tener una selección distinta en esta pestaña. Se lee en
// memoria. Nunca se persiste el enlace ni se altera el carrito de origen.
function local():Local|null{
  try{
    const key='cpf.invitado.v1';
    const raw=sessionStorage.getItem(key);
    if(!raw||sessionStorage.getItem(key+'.pending'))return null;
    const draft=JSON.parse(raw);
    if(!draft||!Number.isSafeInteger(draft.until)||Date.now()>=draft.until||draft.until>Date.now()+86400000||
      typeof draft.cartId!=='string'||!/^[0-9a-f]{32}$/.test(draft.cartId)||!Array.isArray(draft.items)||
      draft.items.length<1||draft.items.length>250)return null;
    const used=new Set<string>();
    const items=draft.items.map((row:Line)=>{
      if(typeof row.sku!=='string'||!/^[A-Z0-9]{7,30}$/.test(row.sku)||used.has(row.sku)||
         !Number.isInteger(row.cantidad)||row.cantidad<1||row.cantidad>9999)throw Error();
      used.add(row.sku);
      return {sku:row.sku,cantidad:row.cantidad};
    });
    return {cartId:draft.cartId,until:draft.until,items};
  }catch{return null}
}

export default function Combine({items,busy,apply}:{items:Line[];busy:boolean;apply:(items:Line[])=>void}){
  const [prior,setPrior]=useState<Local|null>(null);
  const [compare,start]=useState(false);
  const [choices,choose]=useState<Record<string,Resolution>>({});
  const [expired,setExpired]=useState(false);
  useEffect(()=>{setPrior(local())},[]);
  if(!prior)return null;
  const bySku=new Map(items.map(r=>[r.sku,r.cantidad]));
  const fresh=prior.items.filter(r=>!bySku.has(r.sku));
  const matches=prior.items.filter(r=>bySku.has(r.sku));
  const total=items.length+fresh.length;
  const count=(r:Line)=>choices[r.sku]==='local'?r.cantidad:choices[r.sku]==='sum'?
    r.cantidad+bySku.get(r.sku)!:bySku.get(r.sku)!;
  const valid=total<=250&&matches.every(r=>choices[r.sku]&&count(r)<=9999);
  function combine(){
    if(!valid||busy||!prior)return;
    if(JSON.stringify(prior)!==JSON.stringify(local())){setExpired(true);return}
    apply([...matches.map(r=>({sku:r.sku,cantidad:count(r)})),...fresh]);
  }
  return <section className={styles.merge} aria-label="Carrito de esta pestaña">
    <h2>También tenés un carrito en esta pestaña</h2>
    {!compare?<><p>Las selecciones siguen separadas. Solo combiná artículos si ambos carritos son tuyos.</p>
      <div><button disabled={busy} className={styles.secondary} onClick={()=>setPrior(null)}>Usar la propuesta</button>
        <button disabled={busy} className={styles.secondary} onClick={()=>start(true)}>Combinar</button></div>
      <a href="/invitado">Volver al carrito original</a>
    </>:<>
      <p>Se reunirán {total} códigos. El carrito original se conserva. Antes de guardar, verificá las cantidades.</p>
      {total>250&&<p role="alert">La combinación supera el límite de 250 artículos. Ninguna selección cambió.</p>}
      {fresh.length>0&&<p>Se agregarán {fresh.map(l=>l.sku+' × '+l.cantidad).join(', ')}.</p>}
      {matches.map(row=><label key={row.sku}>Elegí la cantidad de {row.sku}
        <select value={choices[row.sku]??''} onChange={e=>choose({...choices,[row.sku]:e.target.value as Resolution})}>
          <option value="" disabled>Elegí una opción</option>
          <option value="local">Carrito original · {row.cantidad}</option>
          <option value="wa">WhatsApp · {bySku.get(row.sku)}</option>
          <option value="sum" disabled={row.cantidad+bySku.get(row.sku)!>9999}>Sumar · {row.cantidad+bySku.get(row.sku)!}</option>
        </select>
      </label>)}
      {expired&&<p role="alert">El carrito cambió o venció. Recargá la página para actualizarlo.</p>}
      <div>
        <button className={styles.primary} disabled={busy||expired||!valid} onClick={combine}>Ver combinación</button>
        <button className={styles.secondary} disabled={busy} onClick={()=>{start(false);choose({})}}>Cancelar</button>
      </div>
    </>}
  </section>;
}
