'use client';

import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Price,RateNotice} from '../GuestMoney';
import styles from './access.module.css';

type Line={sku:string;quantity:number;progress:'shipped'|'processed'|'pending'};
type Order={stage:'review'|'partial'|'approved'|'processed';receipt?:number;original?:number;
  convertedLines:number;totalLines:number;lines?:Line[];shipped?:boolean};
const progress={pending:'En revisión',processed:'Registrado',shipped:'Despachado'};
const invalid='No pudimos verificar el acceso. Revisá los datos. Si el enlace venció o ya lo usaste, ingresá con tu clave o solicitá otro enlace al equipo.';
export default function Access(){
  const [ready,setReady]=useState(false);
  const [activate,setActivate]=useState(false);
  const [info,setInfo]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [order,setOrder]=useState<Order|null>(null);
  const token=useRef('');
  const pending=useRef<AbortController|null>(null);
  const form=useRef<HTMLFormElement>(null);
  function close(){
    pending.current?.abort();
    pending.current=null;
    token.current='';
    form.current?.reset();
    setBusy(false);setError('');setInfo('');setOrder(null);setActivate(false);
  }
  useEffect(()=>{
    if(window.location.hash){
      const match=/^#alta=([0-9a-f]{64})$/.exec(window.location.hash);
      window.history.replaceState(null,'','/invitado/activar');
      if(match){token.current=match[1];setActivate(true)}
      else setError(invalid);
    }
    setReady(true);
    window.addEventListener('pagehide',close);
    return ()=>{window.removeEventListener('pagehide',close);pending.current?.abort()};
  },[]);
  useEffect(()=>{
    if(!order)return;
    const expiry=Date.now()+300000;
    const expire=()=>{
      if(Date.now()>=expiry){close();setInfo('La consulta venció. Ingresá nuevamente para ver el estado actual.')}
    };
    const timeout=window.setTimeout(expire,300001);
    document.addEventListener('visibilitychange',expire);
    return ()=>{window.clearTimeout(timeout);document.removeEventListener('visibilitychange',expire)};
  },[order]);

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||pending.current)return;
    setError('');setInfo('');
    const entry=new FormData(event.currentTarget);
    const cuit=String(entry.get('cuit')).replace(/[-. ]/g,'');
    const password=String(entry.get('password'));
    if(!/^\d{11}$/.test(cuit)){setError('Revisá los 11 dígitos del CUIT.');return}
    if(password.trim().length<12||new TextEncoder().encode(password).length>72){
      setError('Usá al menos 12 caracteres y hasta 72 bytes.');return
    }
    if(activate&&entry.get('repeat')!==password){setError('Las claves no coinciden.');return}
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    try{
      const body=activate?{action:'activate',cuit,password,token:token.current}:{action:'status',cuit,password};
      const res=await fetch('/api/invitado/activar',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
      const result=await res.json();
      if(controller.signal.aborted)return;
      if(!res.ok){setError(res.status===429?'Esperá unos minutos antes de intentar de nuevo.':invalid);return}
      close();
      if(activate)setInfo('Ya creaste tu clave. Ingresá para consultar tu pedido.');
      else setOrder(result);
    }catch{
      if(!controller.signal.aborted)setError('No se pudo confirmar el resultado. Si creaste tu clave, probá ingresar antes de solicitar otro enlace.');
    }finally{
      if(pending.current===controller){pending.current=null;setBusy(false)}
    }
  }
  if(!ready)return <p role="status">Abriendo tu cuenta…</p>;
  return <main className={styles.page}>
    <section>
      <span className={styles.brand}>cellphonefree · Mayoristas</span>
      <h1>{activate?'Creá tu clave':'Mis pedidos'}</h1>
      {info&&<p role="status">{info}</p>}
      {error&&<p role="alert">{error}</p>}
      {!order?<form onSubmit={submit} ref={form}>
        <p>{activate?'El enlace es personal y se usa una sola vez.':'Consultá el estado de tu primera compra con tu CUIT y clave de la tienda.'}</p>
        <label>CUIT<input name="cuit" inputMode="numeric" required maxLength={15} autoComplete="username"/></label>
        <label>{activate?'Nueva clave':'Clave'}<input name="password" type="password" required minLength={12}
          autoComplete={activate?'new-password':'current-password'}/></label>
        {activate&&<><small>Usá 12 caracteres o más. No compartas la clave.</small>
          <label>Repetí la clave<input name="repeat" type="password" required minLength={12} autoComplete="new-password"/></label>
        </>}
        <button type="submit" disabled={busy}>{busy?'Verificando…':activate?'Crear mi clave':'Consultar mi pedido'}</button>
        {activate&&<button className={styles.back} type="button" onClick={close}>Ya tengo clave</button>}
      </form>:<>
        {order.stage==='review'?<p>Tu pedido requiere revisión. Contactá al equipo antes de volver a enviarlo.</p>:<>
          <p>Solicitud Nº {order.receipt}</p>
          <h2>{order.shipped?'Pedido despachado':order.stage==='processed'?'Pedido registrado':
            order.stage==='partial'?'Pedido parcial':'Cuenta habilitada · Pedido en revisión'}</h2>
          <p>{order.convertedLines} de {order.totalLines} códigos registrados. {order.stage==='partial'?
            'Quedan '+(order.totalLines-order.convertedLines)+' pendientes.':order.stage==='approved'?
            'Contactanos para resolver la diferencia sin repetir la compra.':''}</p>
          {order.original!==undefined&&<><p>Importe solicitado originalmente · <Price cents={order.original} inline/></p><RateNotice/></>}
          <details><summary>Ver detalle por código</summary>
            <ul>{order.lines?.map(l=><li key={l.sku}><span>{l.sku} × {l.quantity}</span><span>{progress[l.progress]}</span></li>)}</ul>
          </details>
        </>}
        <button type="button" onClick={close}>Cerrar consulta</button>
      </>}
    </section>
  </main>;
}
