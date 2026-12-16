'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {CircleUserRound,UserRoundCheck,LockKeyhole,LogOut,X,Eye,EyeOff} from 'lucide-react';
import styles from './guestAccount.module.css';

type Prompt={cuit?:string;review?:boolean;logout?:boolean};
async function request(body:{action:'status'|'login'|'logout';cuit?:string;password?:string}){
  const res=await fetch('/api/invitado/cuenta',{method:'POST',credentials:'same-origin',cache:'no-store',
    referrerPolicy:'same-origin',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
  if(!res.ok)throw Object.assign(Error(),{status:res.status});
  const data=await res.json();
  if(typeof data?.signedIn!=='boolean')throw Error();
  return data.signedIn as boolean;
}
export function useGuestAccount(enabled:boolean,onChange:(active:boolean,review:boolean)=>void){
  const [active,setActive]=useState(false);
  const [ready,setReady]=useState(!enabled);
  const [prompt,show]=useState<Prompt|null>(null);
  const generation=useRef(0);
  useEffect(()=>{
    if(!enabled||prompt)return;
    // Comprobar al abrir o recuperar el foco. Cada operación revalida la sesión.
    function check(){
      const id=++generation.current;
      request({action:'status'}).then(ok=>{
        if(generation.current!==id)return;
        setActive(ok);setReady(true);

      }).catch(()=>{if(generation.current===id){setActive(false);setReady(true)}});
    }
    check();
    window.addEventListener('focus',check);
    return ()=>{generation.current++;window.removeEventListener('focus',check)};
  },[enabled,prompt]);
  function complete(signed:boolean){
    setActive(signed);show(null);setReady(true);
    onChange(signed,!!prompt?.review);
  }
  const enter=(cuit='',review=true)=>show({cuit,review});
  const button=(disabled:boolean)=>enabled&&<button type="button" className={styles.profile} disabled={disabled||!ready}
    data-account-open="" data-account-state={active?'active':'guest'} aria-haspopup="dialog"
    aria-label={active?'Mi cuenta · Sesión iniciada':'Ingresar a mi cuenta'}
    onClick={()=>active?show({logout:true}):enter('',false)}>
    {active?<UserRoundCheck size={21} aria-hidden/>:<CircleUserRound size={21} aria-hidden/>}
    <span>{active?'Mi cuenta':'Ingresar'}</span>
  </button>;
  const dialog=prompt&&<AccountDialog prompt={prompt} cancel={()=>show(null)} complete={complete}/>;
  return {enabled,active,ready,enter,button,dialog,expire:()=>setActive(false)};
}

function AccountDialog({prompt,cancel,complete}:{prompt:Prompt;cancel:()=>void;complete:(active:boolean)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [error,warn]=useState('');
  const [busy,wait]=useState(false);
  const [visible,reveal]=useState(false);
  const locked=useRef(false);
  useEffect(()=>{
    const node=ref.current!;
    node.showModal();
    node.querySelector<HTMLInputElement>(prompt.cuit?'[name=password]':'[name=cuit]')?.focus();
    return ()=>node.close();
  },[prompt]);
  async function send(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(locked.current)return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    const cuit=String(fields.get('cuit')??'').trim().replace(/[ .-]/g,'');
    const password=String(fields.get('password')??'');
    if(!prompt.logout&&(!/^(?:\d{7,8}|\d{11})$/.test(cuit)||!password.trim())){
      warn('Revisá el CUIT o DNI y escribí tu contraseña.');return;
    }
    locked.current=true;wait(true);warn('');
    const input=form.querySelector<HTMLInputElement>('[name=password]');
    if(input)input.value='';
    try{
      const ok=await request(prompt.logout?{action:'logout'}:{action:'login',cuit,password});
      if(prompt.logout){
        if(ok)throw Error();
        try{localStorage.removeItem('user')}catch{/* La sesión del servidor ya se cerró. */}
      }else if(!ok)throw Error();
      complete(ok);
    }catch(e){
      const status=(e as {status?:number}).status;
      warn(status===429?'Alcanzaste el límite de intentos. Probá más tarde.':
        status===401||status===400?'No pudimos verificar tus datos. Revisalos o consultá a tu vendedor.':
        'No pudimos comprobar la sesión. Volvé a intentarlo.');
    }finally{locked.current=false;wait(false)}
  }
  return <dialog ref={ref} className={styles.modal} data-account-dialog="" aria-labelledby="account-title"
    onCancel={e=>{e.preventDefault();if(!busy)cancel()}}>
    <button type="button" aria-label="Cerrar ventana" className={styles.close} disabled={busy} onClick={cancel}><X size={20}/></button>
    <div className={styles.icon}>{prompt.logout?<UserRoundCheck size={26}/>:<CircleUserRound size={26}/>}</div>
    <h2 id="account-title">{prompt.logout?'Mi cuenta':'Ingresá a tu cuenta'}</h2>
    <p>{prompt.logout?'Sesión iniciada. Al salir, el pedido sin confirmar seguirá en esta pestaña.':
      'Conservamos los artículos que elegiste. Podés revisarlos antes de confirmar.'}</p>
    <form data-account-login="" onSubmit={send}>
      {!prompt.logout&&<>
        <label>CUIT o DNI<input name="cuit" autoComplete="username" placeholder="Sin puntos ni guiones" inputMode="numeric"
          disabled={busy} maxLength={16} defaultValue={prompt.cuit} required/></label>
        <label htmlFor="account-pass">Contraseña</label>
        <div className={styles.password}>
          <input id="account-pass" name="password" type={visible?'text':'password'} autoComplete="current-password" required disabled={busy}/>
          <button type="button" aria-label={visible?'Ocultar contraseña':'Mostrar contraseña'} onClick={()=>reveal(!visible)}>
            {visible?<EyeOff size={19}/>:<Eye size={19}/>}
          </button>
        </div>
      </>}
      {error&&<div role="alert" className={styles.error}>{error}</div>}
      <button type="submit" disabled={busy} data-account-logout={prompt.logout?'':undefined} className={styles.primary}>
        {prompt.logout?<LogOut size={17}/>:<LockKeyhole size={16}/>}{busy?'Verificando…':prompt.logout?'Cerrar sesión':'Ingresar'}
      </button>
      <button type="button" className={styles.cancel} disabled={busy} onClick={cancel}>Volver a la compra</button>
    </form>
  </dialog>;
}
export function ExistingCustomer({click,disabled}:{click:()=>void;disabled:boolean}){
  return <button className={styles.already} type="button" data-account-open="" onClick={click} disabled={disabled} aria-haspopup="dialog">
    <CircleUserRound size={20} aria-hidden/>¿Ya sos cliente? Ingresá
  </button>;
}
