'use client';
import {PackPrice,Price,RateNotice} from './GuestMoney';
import GuestCheckout from './GuestCheckout';
import {useGuestAccount} from './GuestAccount';
import {completeReview,erpEnabled,hasReceipt,needsStatus,pendingMessage,replicaEnabled,stockMessage,unavailableMessage,usedMessage} from './accountRecovery168';
import {bridgeEnabled,bridgeRecovery,bridgeRequest,bridgeConfirmRejected,pendingNotice,pendingRequest,type Progress} from './pendingRequest';
import {useState,useMemo,useEffect,useRef} from 'react';
import {Check,ChevronRight,Expand,LayoutGrid,List,LockKeyhole,Minus,Package,Plus,Search,ShoppingBag,Trash2,X} from 'lucide-react';
import type {GuestProduct} from '@/lib/guestCatalog';
import type {GuestDifference} from '@/lib/guestDifferences';
import GuestGallery from './GuestGallery';
import QuickList from './QuickList';
import {BrowseSummary,clearChoice,DesignBrowser,FilterBar} from './DesignBrowser';
import {QuickAdvice,QuickProgress} from './QuickAdvice';
import GuestDesigns from './GuestDesigns';
import {commercialName,compareCategory,compareDesign} from '@/lib/guestAlphabet';
import {useGuestResults} from './useGuestResults';
import styles from './guest.module.css';

type Line={sku:string;cantidad:number};
type Cart={cartId:string;items:Line[];until:number};
type Review={lines:(Line & Pick<GuestProduct,'title'|'brand'|'model'|'description'> & {cents:number;subtotal:number})[];
  totalCents:number;minimumCents:number;expires:number;proof:string;canConfirm:boolean};
const money=(cents:number)=><Price cents={cents}/>;
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const fresh=():Cart=>({cartId:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join(''),items:[],until:Date.now()+86400000});
function readCart(key:string):Cart|null{
  const raw=sessionStorage.getItem(key);
  if(!raw) return null;
  const value=JSON.parse(raw);
  if(!value || !Number.isSafeInteger(value.until) || value.until<=Date.now() || value.until>Date.now()+86400000 ||
    typeof value.cartId!=='string' || !/^[0-9a-f]{32}$/.test(value.cartId) ||
    !Array.isArray(value.items) || !value.items.length || value.items.length>250) return null;
  const used=new Set<string>();
  const items=value.items.map((l:Line)=>{
    if(!l || typeof l.sku!=='string' || !/^[A-Z0-9]{7,30}$/.test(l.sku) || used.has(l.sku) ||
       !Number.isInteger(l.cantidad) || l.cantidad<1 || l.cantidad>9999) throw Error();
    used.add(l.sku);
    return {sku:l.sku,cantidad:l.cantidad};
  });
  return {cartId:value.cartId,items,until:value.until};
}
function Photo({product:p}:{product?:GuestProduct}){
  const [failed,fail]=useState(false);
  return p?.image&&!failed?<img loading="lazy" alt={p.description} src={p.image} onError={()=>fail(true)}/>:
    <span className="noPhoto"><Package size={26}/>Sin foto</span>;
}
function Quantity({qty,step,label,set,fast=false,error='',invalid}:{
  qty:number;step:number;label:string;set:(n:number)=>void;fast?:boolean;
  error?:string;invalid?:(message:string)=>void;
}){
  const [draft,edit]=useState<string|null>(null);
  const apply=(n:number)=>{
    edit(null);
    if(fast&&(!Number.isInteger(n)||n<0||n>9999||n%step)){
      invalid?.(step===10?'Usá múltiplos de 10 entre 0 y 9990.':'Usá números enteros de 0 a 9999.');
      return;
    }
    set(n);
  };
  return <><div className="quantity">
    <button aria-label={'Restar '+label} disabled={!qty} onClick={()=>apply(qty-step)}>{qty===step?<Trash2 size={16}/>:<Minus size={16}/>}</button>
    <input aria-label={'Cantidad de '+label} type="text" inputMode="numeric" value={draft??String(qty)}
      onFocus={e=>e.currentTarget.select()} onChange={e=>edit(e.target.value)}
      aria-invalid={!!error} enterKeyHint={fast?'next':undefined}
      onKeyDown={e=>{
        if(e.key!=='Enter')return;
        e.preventDefault();
        const field=e.currentTarget;
        if(fast&&/^\d{1,4}$/.test(field.value)&&Number(field.value)%step===0){
          const fields=Array.from(field.closest('.browse')?.querySelectorAll<HTMLInputElement>('[data-quick-sku] input:enabled')??[]);
          const next=fields[fields.indexOf(field)+1];
          if(next){next.focus();return}
        }
        field.blur();
      }}
      onBlur={()=>{
        if (draft===null || draft==='') { edit(null); return; }
        // No transformar signos, decimales o pegados largos en otra cantidad válida.
        apply(/^\d{1,4}$/.test(draft) ? Number(draft) : NaN);
      }}/>
    <button aria-label={'Sumar '+label} disabled={qty+step>9999} onClick={()=>apply(qty+step)}><Plus size={17}/></button>
  </div>{error&&<small data-quick-error="" role="alert">{error} Se mantuvo la cantidad anterior.</small>}</>;
}
const errors:Record<string,string>={
  ERP_UNAVAILABLE:unavailableMessage,
  STOCK:stockMessage,
  ACCOUNT:'Para confirmar necesitás una cuenta habilitada. Podés pedir el alta por WhatsApp. Tu selección sigue guardada.',
  MINIMUM:'Revisá el mínimo de compra antes de confirmar.',
  CHECK:'Hay artículos o condiciones de tu cuenta que requieren verificación. Conservamos tu selección.',
  CHANGED:'Cambió el precio, el artículo, la disponibilidad o la cuenta. Revisá la selección y volvé a calcular el pedido.',
  EXPIRED:'La revisión venció. Volvé a revisar el carrito para actualizar los precios.',
  USED:'Este carrito ya se procesó. Consultá tus pedidos antes de armar otro.',
  INVALID:'Revisá los artículos y las cantidades. No pudimos validar el carrito.',
  OFF:'La confirmación no está disponible en este momento. Conservamos tu selección.'
};
export default function GuestShop({demo,smart=false,compare=false}:{demo?:GuestProduct[];smart?:boolean;compare?:boolean}){
  const key=demo?'cpf.demo.v1':'cpf.invitado.v1';
  const viaErp=!demo&&erpEnabled();
  const replica=!demo&&replicaEnabled();
  const guestMode=!demo&&process.env.NEXT_PUBLIC_GUEST_PENDING_V158==='1';
  const [guestForm,checkout]=useState(false);
  const [guestOrder,markGuest]=useState(false);
  const [stage,setStage]=useState<Progress>();
  const recovery=key+'.guest';
  const bridge=guestMode&&bridgeEnabled();
  const [bridgeBlocked,blockBridge]=useState(false);
  const [legacy,products]=useState<GuestProduct[]>([]);
  const [legacyLoad,status]=useState<'loading'|'loaded'|'failed'>('loading');
  const [retry,reload]=useState(0);
  const [recheck,setRecheck]=useState(false);
  const [,version]=useState(0);
  const [filter,search]=useState('');
  const [subcategory,choose]=useState('');
  const [design,setDesign]=useState('');
  const [kind,setKind]=useState('');
  const [undo,setUndo]=useState<Line[]|null>(null);
  const [page,limit]=useState(24);
  const [cart,store]=useState<Cart|null>(null);
  const [drawer,open]=useState(false);
  const [detail,inspect]=useState<{sku:string;opener:HTMLButtonElement}|null>(null);
  const [detailError,warnDetail]=useState('');
  const [notice,say]=useState('');
  const [issues,report]=useState<GuestDifference[]>([]);
  const [priceCart,quoteAgain]=useState('');
  const renewPrices=viaErp&&priceCart===cart?.cartId&&issues.length>0;
  const [busy,wait]=useState(false);
  const [logged,login]=useState(false);
  const [review,preview]=useState<Review|null>(null);
  const [order,done]=useState<number|null>(null);
  const [uncertain,hold]=useState(false);
  const [local,storage]=useState(true);
  const startReview=useRef(false);
  const locked=useRef(false);
  const container=useRef<HTMLElement>(null);
  const account=useGuestAccount(!demo&&process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1',(signed,resume)=>{
    if(bridgeBlocked)return;
    preview(null);say('');report([]);
    if(!signed){done(null);setStage(undefined);open(false);return}
    if(replica&&recheck){open(true);say(pendingMessage);return}
    if(resume){
      checkout(false);open(true);
      try{sessionStorage.removeItem(recovery)}catch{/* La selección se conserva en esta pestaña. */}
      if(cannotReview&&!recheck)say('Revisá las cantidades o la disponibilidad antes de confirmar.');
      else void submit('revisar');
    }
  });
  useEffect(()=>{
    let pendingAccount:string|null=null;
    function cannotRecover(){
      store(null);setRecheck(true);open(true);
      say('Hay un envío sin verificar y no encontramos su selección original en esta pestaña. Consultá Mis pedidos o escribinos por WhatsApp antes de repetirlo.');
    }
    try{
      if(viaErp)pendingAccount=sessionStorage.getItem(key+'.pending');
      const saved=readCart(key);
      if(pendingAccount&&pendingAccount!==saved?.cartId){
        if(!saved)sessionStorage.removeItem(key);
        cannotRecover();return;
      }
      store(saved??fresh());
      const previous=guestMode?sessionStorage.getItem(recovery):null;
      const pending=bridgeRecovery(sessionStorage,recovery,bridge);
      if(pendingAccount&&(pending.kind!=='none'||previous===pendingAccount)){
        blockBridge(true);open(true);
        say('Hay envíos que requieren verificación. Consultanos por WhatsApp antes de hacer otro pedido.');
        return;
      }
      if(pending.kind!=='none'){
        open(true);blockBridge(true);
        if(pending.kind==='status'){
          wait(true);locked.current=true;
          void bridgeRequest({source:'web',action:'guestStatus',cartId:pending.id},sessionStorage,recovery)
            .then(d=>guestDone(d.orderId,{...d,priorGuest:d.priorGuest===true||!!saved&&saved.cartId!==pending.id}))
            .catch(()=>say('No pudimos verificar el último envío. Consultanos por WhatsApp antes de repetir el pedido.'))
            .finally(()=>{wait(false);locked.current=false});
        }else say('Hay un envío anterior que requiere verificación. Consultanos por WhatsApp antes de hacer otro pedido.');
      }else if(previous&&(!saved||saved.cartId===previous)&&/^[0-9a-f]{32}$/.test(previous)){
        open(true);wait(true);locked.current=true;
        void pendingRequest({source:'web',cartId:previous,items:[],action:'guestStatus'}).then(d=>{
          if(Number.isSafeInteger(d.orderId)&&d.orderId>0)guestDone(d.orderId,d);
          else sessionStorage.removeItem(recovery);
        }).catch(()=>say('No pudimos verificar el último envío. Consultanos antes de repetir el pedido.'))
          .finally(()=>{wait(false);locked.current=false});
      }
      if(!saved) sessionStorage.removeItem(key);
      if(pending.kind==='none'&&saved && sessionStorage.getItem(key+'.pending')===saved.cartId){
        setRecheck(true);open(true);
        say(viaErp?pendingMessage:'El envío anterior quedó sin respuesta. Verificá el estado antes de editar o confirmar.');
      }
      if(pending.kind==='none'&&saved&&!(replica&&pendingAccount)&&new URLSearchParams(location.search).get('revisar')==='1') startReview.current=true;
    }catch{if(pendingAccount)cannotRecover();else store(fresh());storage(false)}
    function returned(event:PageTransitionEvent){if(event.persisted) location.reload()}
    window.addEventListener('pageshow',returned);
    return ()=>window.removeEventListener('pageshow',returned);
  },[key,guestMode,recovery,bridge,viaErp,replica]);
  const advanced=smart&&!demo;
  const quickEnabled=advanced&&process.env.NEXT_PUBLIC_GUEST_QUICK_V160==='1';
  const [fast,setFast]=useState(false);
  const [rejected,markRejected]=useState<Record<string,string>>({});
  const invalidCodes=Object.keys(rejected);
  const designs=advanced&&process.env.NEXT_PUBLIC_GUEST_DESIGNS_V158==='1';
  const explore=quickEnabled&&process.env.NEXT_PUBLIC_GUEST_BROWSE_V164==='1';
  const fastBrowse=quickEnabled&&fast;
  const [choice,pick]=useState(clearChoice);
  const result=useGuestResults(advanced,cart,filter,subcategory,kind,retry,designs?design:'',
    explore,choice.brand,choice.model,fast?choice.expanded:'',fast?choice.focused:'',fastBrowse);
  const info=(explore||fastBrowse)&&result.load!=='failed'?result.browse:undefined;
  // Un único diseño se presenta abierto, incluso si excede una página de fichas.
  const grouped=!!(fastBrowse&&info&&info.total>24&&info.designs.length>1);
  const quick=quickEnabled?result.quick:undefined;
  const load=advanced?result.load:legacyLoad;
  const catalog=advanced?result.all:legacy;
  useEffect(()=>{
    if(advanced)return;
    const ctrl=new AbortController();
    async function fetchAll() {
      status('loading');products([]);
      if(demo){products(demo);status('loaded');return}
      const all=new Map<string,GuestProduct>(),seen=new Set<string>();
      let after:string|null=null;
      do{
        const endpoint:string='/api/invitado/productos'+(after?'?after='+encodeURIComponent(after):'');
        const response:Response=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)]),credentials:'omit'});
        if(!response.ok) throw Error();
        const data:{products:GuestProduct[];next:string|null}=await response.json();
        if(ctrl.signal.aborted)return;
        for(const p of data.products){if(all.has(p.sku)) throw Error();all.set(p.sku,p)}
        after=data.next;
        if(after!==null && (!/^[A-Z0-9]{7,30}$/.test(after)||seen.has(after))) throw Error();
        if(after)seen.add(after);
        products([...all.values()]);
      }while(after);
      status('loaded');
    }
    fetchAll().catch(()=>{if(!ctrl.signal.aborted) status('failed')});
    return ()=>ctrl.abort();
  },[demo,retry,advanced]);
  const byCode=useMemo(()=>new Map(catalog.map(p=>[p.sku,p])),[catalog]);
  const item=detail&&byCode.get(detail.sku);
  // category es la subcategoría del ERP. Las secciones de inicio son independientes.
  const legacyGroups=useMemo(()=>[...new Set(catalog.map(p=>p.category))],[catalog]);
  const legacyFiltered=useMemo(()=>{
    if(advanced)return [];
    const tokens=fold(filter.trim()).split(/\s+/);
    return catalog.filter(p=>{
      if(subcategory && p.category!==subcategory) return false;
      const text=fold([p.description,p.sku,p.category].join(' '));
      return tokens.every(t=>text.includes(t));
    });
  },[catalog,subcategory,filter,advanced]);
  const groups=useMemo(()=>fastBrowse?[...result.groups].sort(compareCategory):
    advanced?result.groups:legacyGroups,[fastBrowse,advanced,result.groups,legacyGroups]);
  const filtered=advanced?result.rows:legacyFiltered;
  const resetFilters=()=>{choose('');search('');setKind('');setDesign('');limit(24);pick(clearChoice)};
  const lines=cart?.items??[];
  const chosen=item?lines.find(l=>l.sku===item.sku)?.cantidad:undefined;
  const units=lines.reduce((sum,line)=>sum+line.cantidad,0);
  const missing=lines.some(l=>!byCode.has(l.sku));
  const wrongPack=advanced&&lines.some(l=>l.cantidad%(byCode.get(l.sku)?.step??1)!==0);
  const cannotReview=missing||wrongPack||!!invalidCodes.length||(compare&&advanced&&load==='failed');
  const priced=lines.every(l=>byCode.get(l.sku)?.cents!==undefined);
  const amount=lines.reduce((sum,l)=>sum+l.cantidad*(byCode.get(l.sku)?.cents??0),0);
  function save(next:Cart,edited?:string) {
    if(!edited)markRejected({});
    report(prior=>edited?prior.filter(d=>d.sku!==edited):[]);store(next);
    try{
      if(next.items.length) sessionStorage.setItem(key,JSON.stringify(next));
      else sessionStorage.removeItem(key);
      storage(true);
    }catch{storage(false)}
  }
  function change(sku:string,cantidad:number) {
    if(locked.current||bridgeBlocked||uncertain||recheck||!cart||review) return;
    function invalid(message:string){
      if(detail)warnDetail(message);
      else{say(message);open(true)}
    }
    const step=byCode.get(sku)?.step??1;
    if(!Number.isInteger(cantidad)||cantidad<0||cantidad>9999||cantidad%step!==0){
      invalid('Usá números enteros en múltiplos de '+step+' hasta 9999 unidades.');return;
    }
    if(detail)warnDetail('');
    if(Object.hasOwn(rejected,sku))markRejected(prior=>{
      const next={...prior};delete next[sku];return next;
    });
    if ((lines.find(l=>l.sku===sku)?.cantidad??0)===cantidad) { say(''); return; }
    let items=lines.filter(l=>l.sku!==sku);
    if(cantidad) items=items.length===lines.length?[...items,{sku,cantidad}]:lines.map(l=>l.sku===sku?{sku,cantidad}:l);
    if(items.length>250){invalid('El carrito admite hasta 250 artículos distintos.');return}
    if(advanced)setUndo(lines);
    say('');markGuest(false);done(null);save({...fresh(),items},sku);
  }
  async function submit(action:'revisar'|'confirmar',simLogin=false) {
    // Al recuperar un envío, la revisión autenticada puede llegar antes del catálogo.
    // La confirmación siempre exige esa revisión y revalida todas las líneas en servidor.
    if(!cart||!units||locked.current||bridgeBlocked||(action==='revisar'&&!recheck&&cannotReview))return;
    if(cart.until<=Date.now()&&!uncertain&&!recheck){
      setUndo(null);preview(null);save(fresh());say('La selección de esta pestaña venció a las 24 horas.');return;
    }
    const confirm=action==='confirmar';
    if(confirm && (recheck || !review || !review.canConfirm || review.totalCents<review.minimumCents))return;
    if(replica&&confirm&&review){
      if(review.expires<=Date.now()){preview(null);say(errors.EXPIRED);return}
      if(!account.active){preview(null);account.enter();return}
    }
    const cartId=cart.cartId;
    function requireStatus(message=pendingMessage){
      hold(false);setRecheck(true);preview(null);say(message);
      try{sessionStorage.setItem(key+'.pending',cartId)}catch{storage(false)}
    }
    locked.current=true;setUndo(null);wait(true);report([]);say('');open(true);
    try{
      if(demo){
        if(!logged&&!simLogin){login(true);return}
        if(confirm){done(1);preview(null);save(fresh());return}
        preview({lines:lines.map(l=>{
          const p=byCode.get(l.sku)!;return {...l,title:p.title,brand:p.brand,model:p.model,description:p.description,cents:p.cents!,subtotal:l.cantidad*p.cents!};
        }),totalCents:amount,minimumCents:0,expires:Date.now()+900000,proof:'',canConfirm:true});
        return;
      }
      // Tras mostrar la diferencia, pedir el cálculo completo del mismo carrito.
      // El precio del catálogo podría seguir desactualizado. El servidor firma la nueva revisión.
      const previous=compare&&advanced&&!confirm&&!recheck&&!uncertain&&priced&&!renewPrices
        ?{previousCents:lines.map(l=>byCode.get(l.sku)!.cents)}:{};
      const body={cartId:cart.cartId,items:lines,...previous,...(replica&&recheck?{action:'recover'}:{}),
        ...(confirm&&review?{proof:review.proof,expires:review.expires,...(replica?{accepted:true}:{})}:{})};
      if(confirm) {
        try{
          if(viaErp){
            const other=sessionStorage.getItem(key+'.pending');
            if(other){
              if(other===cartId)requireStatus();
              else{blockBridge(true);say('Hay otro envío en verificación. Consultanos antes de repetir el pedido.')}
              return;
            }
            sessionStorage.setItem(key,JSON.stringify(cart));
          }
          sessionStorage.setItem(key+'.pending',cartId);
        }
        catch{say('Para poder recuperar tu pedido, habilitá el almacenamiento de esta pestaña.');return}
      }
      const res=await fetch('/api/invitado/'+action,{method:'POST',cache:'no-store',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(25000)});
      if(res.status===401){
        if(account.enabled){
          account.expire();preview(null);
          if(uncertain||recheck){hold(false);setRecheck(true)}
          else if(confirm)sessionStorage.removeItem(key+'.pending');
          say('Ingresá de nuevo para verificar el pedido. Conservamos tu selección.');
          account.enter();return;
        }
        if(uncertain){hold(false);setRecheck(true);preview(null);say('La sesión venció durante el envío. Ingresá de nuevo para comprobar el pedido.');return}
        if(confirm)sessionStorage.removeItem(key+'.pending');
        if(!local){say('Habilitá el almacenamiento en esta pestaña para conservar el carrito al ingresar.');return}
        sessionStorage.setItem(key,JSON.stringify({...cart,until:Date.now()+86400000}));
        if(new URLSearchParams(location.search).has('revisar')){
          say('La sesión no está disponible. Volvé a ingresar para revisar.');preview(null);history.replaceState(null,'','/invitado');return;
        }
        location.assign('/?desde=invitado');return;
      }
      const data=await res.json();
      if(replica&&recheck&&res.ok&&data?.state==='empty'&&data.canConfirm===false&&Object.keys(data).length===2){
        sessionStorage.removeItem(key+'.pending');
        hold(false);setRecheck(false);preview(null);
        say('No hay un pedido registrado. Revisá tu selección y los precios antes de confirmar.');
        return;
      }
      if(replica&&recheck&&(!res.ok||!hasReceipt(data))){
        requireStatus(data?.code==='USED'?usedMessage:pendingMessage);return;
      }
      if(!res.ok){
        if(viaErp&&needsStatus(res.status,data.code,confirm)){
          requireStatus(data.code==='USED'?usedMessage:pendingMessage);return;
        }
        if(viaErp&&recheck&&data.code==='ERP_UNAVAILABLE'){say(pendingMessage);return}
        if(res.status>=500 && confirm)throw Error();
        if((compare&&!confirm||replica)&&!recheck&&!uncertain&&data.code==='DIFFERENCES'&&Array.isArray(data.differences)){
          if(confirm)sessionStorage.removeItem(key+'.pending');
          preview(null);report(data.differences);
          if(viaErp&&data.differences.length&&data.differences.every((d:GuestDifference)=>
            d.kind==='price'&&Number.isSafeInteger(d.unitCents)&&Number(d.unitCents)>0&&lines.some(line=>line.sku===d.sku))){
            quoteAgain(cartId);
            say('Hay precios nuevos. Revisá los importes marcados y volvé a calcular el pedido antes de confirmar.');
            return;
          }
          quoteAgain('');
          const count=new Set(data.differences.map((d:GuestDifference)=>d.sku)).size;
          say((count===1?'Hay un artículo con cambios.':'Hay '+count+' artículos con cambios.')+
            ' Revisá las líneas marcadas. Conservamos tu selección.');
          reload(n=>n+1);
          return;
        }
        const definitivelyRejected=res.status===409&&(['EXPIRED','MINIMUM','CHANGED','CHECK'].includes(data.code)||viaErp&&data.code==='STOCK');
        if(data.code==='USED'){hold(false);setRecheck(true);preview(null)}
        else if(definitivelyRejected || (!uncertain&&!recheck)){
          sessionStorage.removeItem(key+'.pending');hold(false);setRecheck(false);preview(null);
        }
        say((data.sku?data.sku+' · ':'')+(errors[data.code]??'No pudimos validar el carrito. Volvé a intentarlo.'));
        if(['CHANGED','CHECK','EXPIRED','STOCK'].includes(data.code))reload(n=>n+1);
        return;
      }
      if(confirm || data.recovered===true){
        if(!Number.isSafeInteger(data.orderId)||data.orderId<1)throw Error();
        hold(false);setRecheck(false);done(data.orderId);preview(null);save(fresh());
        try{sessionStorage.removeItem(key+'.pending')}catch{/* El acuse sigue en el servidor. */}
      } else{
        if(viaErp&&!completeReview(data,lines))throw Error();
        if(replica&&data.expires<=Date.now()){preview(null);say(errors.EXPIRED);return}
        if(recheck){setRecheck(false);sessionStorage.removeItem(key+'.pending')}
        preview(data);
        if(data.lines.some((l:Review['lines'][number])=>byCode.has(l.sku)&&l.description!==byCode.get(l.sku)?.description))
          say('Se actualizó la descripción de un artículo. Verificá el modelo y el precio antes de confirmar.');
        else if(priced && data.lines.some((l:Review['lines'][number])=>l.cents!==byCode.get(l.sku)?.cents))
          say('Se actualizaron los precios. Verificá el nuevo detalle antes de confirmar.');
      }
    } catch {
      if(viaErp&&(confirm||recheck))requireStatus();
      else if(confirm){hold(true);say('No recibimos la confirmación. Reintentá con el mismo carrito para comprobar el resultado sin duplicar el pedido.')}
      else say('No pudimos revisar el pedido. Tu carrito se conserva en esta pestaña.');
    }finally{locked.current=false;wait(false);if(container.current)container.current.scrollTop=0}
  }
  useEffect(()=>{
    if(!cart||!startReview.current||(missing&&!recheck&&load==='loading'))return;
    startReview.current=false;open(true);
    if(!cannotReview||recheck)void submit('revisar');
  },[cart,load,missing,cannotReview,recheck]);
  useEffect(()=>{
    if(!drawer)return;
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))open(false)};
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[drawer]);
  function stepper(p:GuestProduct,qty:number,rapid=false){
    if(advanced&&qty%p.step!==0){
      const next=Math.min(Math.ceil(qty/p.step),Math.floor(9999/p.step))*p.step;
      return <><small role="alert">Tenés {qty}. Ahora se vende de a {p.step}.</small>
        <button className="link" onClick={()=>change(p.sku,next)}>Cambiar a {next} unidades</button></>;
    }
    return <Quantity fast={rapid} step={p.step} qty={qty} label={p.description+' · '+p.sku}
      error={rapid?rejected[p.sku]:undefined} invalid={message=>markRejected(prev=>({...prev,[p.sku]:message}))}
      set={n=>change(p.sku,n)}/>;
  }
  useEffect(()=>{
    if(!cart?.items.length || recheck || uncertain || busy || bridgeBlocked) return;
    const expire=()=>{setUndo(null);preview(null);save(fresh());say('El carrito venció después de 24 horas en esta pestaña.')};
    const timeout=window.setTimeout(expire,Math.max(0,cart.until-Date.now()));
    return ()=>window.clearTimeout(timeout);
  },[cart,uncertain,recheck,busy,bridgeBlocked]);
  useEffect(()=>{
    const viewport=window.matchMedia('(max-width: 900px)');
    const refresh=()=>version(v=>v+1);
    viewport.addEventListener('change',refresh);
    return ()=>viewport.removeEventListener('change',refresh);
  },[]);
  const refreshing=advanced&&(load==='loading'||result.loadingNew);
  const frozen=busy||bridgeBlocked||!!review||uncertain||recheck||refreshing;
  const offers=new Map(issues.filter(d=>d.offered!=null).map(d=>[d.sku,d.offered!]));
  const adjusted=lines.map(l=>({...l,cantidad:Math.min(l.cantidad,offers.get(l.sku)??l.cantidad)})).filter(l=>l.cantidad>0);
  const priceSummary=review?money(review.totalCents):advanced&&(cannotReview||renewPrices||(issues.length>0&&refreshing))?'A verificar':priced?money(amount):'Al ingresar';
  const progress=!account.active&&quick&&priced&&!cannotReview&&!issues.length&&!frozen&&!order&&units>0?quick:undefined;
  const count=units.toLocaleString('es-AR')+(units===1?' unidad':' unidades');
  // En pedido rápido la tira y el selector comparten una sola identidad de diseño.
  const currentDesign=fastBrowse?choice.focused:design;
  const strip=useMemo(()=>fastBrowse?[...result.designs].sort((a,b)=>
    compareDesign({...a,category:subcategory},{...b,category:subcategory})):result.designs,
    [result.designs,fastBrowse,subcategory]);
  const carousel=designs&&subcategory&&<GuestDesigns key={subcategory} options={strip}
    value={currentDesign} onChange={d=>{
      if(fastBrowse)pick({...clearChoice,focused:d,expanded:d});
      else{pick(clearChoice);setDesign(d)}
    }} pending={load!=='loaded'}/>;
  const variants=fastBrowse&&info&&!refreshing&&<QuickList key={result.key} rows={filtered} lines={lines} nested={grouped}
    controls={(p,n)=><fieldset disabled={frozen||!cart}>{stepper(p,n,true)}</fieldset>}
    inspect={(p,opener)=>{warnDetail('');inspect({sku:p.sku,opener})}}/>;
  const invalidNotice=invalidCodes.length>0&&<div role="alert" className="notice">
    Cantidad inválida en {invalidCodes.join(', ')}. Corregila o conservá las cantidades anteriores.
    <div><button type="button" className="link" onClick={()=>markRejected({})}>Mantener cantidades anteriores</button></div>
  </div>;
  function guestDone(id:number,next?:Progress){
    setStage(next);
    markGuest(true);done(id);preview(null);setUndo(null);
    if(bridge&&next?.priorGuest)say('Encontramos un pedido anterior. Conservamos tu selección actual sin enviarla.');
    else{save(fresh());say('')}
    if(bridge){
      try{sessionStorage.removeItem(recovery+'.bridge167');blockBridge(false)}catch{storage(false)}
    }
    checkout(false);open(true);
  }
  if(guestMode&&guestForm&&cart)return <>{account.dialog}<GuestCheckout
    bridge={bridge}
    onLogin={account.enabled&&!bridgeBlocked?cuit=>account.enter(cuit):undefined}
    basket={cart.items}
    request={async body=>{
      if(cart.until<=Date.now()&&body.action!=='guestStatus')throw Object.assign(Error(),{code:'EXPIRED'});
      const input={...body,source:'web',cartId:cart.cartId,items:cart.items};
      if(body.action==='guestConfirm'){
        if(bridge)blockBridge(true);
        else sessionStorage.setItem(recovery,cart.cartId);
      }
      const data=bridge?await bridgeRequest(input,sessionStorage,recovery).catch(error=>{
        if(body.action==='guestConfirm'&&bridgeConfirmRejected(error?.code))blockBridge(false);
        else if(body.action==='guestReview'&&['REVIEW','USED'].includes(error?.code))blockBridge(true);
        throw error;
      }):await pendingRequest(input);
      if(body.action==='stockApply'){
        setUndo(cart.items);save({...cart,items:data.items});sessionStorage.removeItem(recovery);
      }
      return data;
    }}
    onDone={guestDone} onClose={()=>{checkout(false);open(true)}}/></>;
  return <main className={styles.shop} data-account={account.enabled?'yes':undefined} data-paged={advanced?'yes':'no'} data-fast={quickEnabled&&fast}>
    {account.dialog}
    {demo&&<div className="demo">Demostración · Datos de prueba · Sin conexión a la tienda</div>}
    <header><div className="wrap top">
      <div className="brand"><img alt="" src="/logo_orange_on_transparent.png"/><strong>cellphonefree</strong></div>
      <span className="mode">{review?'Revisión del pedido':'Tienda mayorista'}</span>
      {account.button(busy||uncertain||bridgeBlocked||recheck&&!cart)}
      <button className="bag" aria-label="Abrir carrito" onClick={()=>{open(true);if(window.matchMedia("(min-width: 901px)").matches)container.current?.scrollIntoView({block:"nearest"})}}><ShoppingBag size={19}/>Carrito <b>{units}</b></button>
    </div></header>
    <div className="wrap layout">
      <section className="browse" inert={drawer && typeof window!=='undefined' && window.matchMedia('(max-width: 900px)').matches}>
        <h1>Armá tu pedido</h1>
        {account.active?<p>Al revisar el pedido, verificamos los precios y las condiciones de tu cuenta.</p>:
          <p>Primera compra desde <Price cents={20000} short inline/> en mercadería. {!fast&&(guestMode?'Podés enviar tu pedido como invitado.':'Solo necesitás una cuenta habilitada para confirmar.')}</p>}
        {!demo&&!drawer&&<RateNotice refreshKey={review?.expires}/>}
        {quickEnabled&&<div className={styles.view} role="group" aria-label="Vista del catálogo">
          <button type="button" aria-pressed={!fast} onClick={()=>{if(fastBrowse&&subcategory&&designs)setDesign(choice.focused);setFast(false);pick(explore?{...choice,expanded:'',focused:''}:clearChoice)}}><LayoutGrid size={17}/>Ver productos</button>
          <button type="button" aria-pressed={fast} onClick={()=>{if(!fast&&design){pick({...choice,focused:design,expanded:design});setDesign('')}setFast(true)}}><List size={18}/>Pedido rápido</button>
        </div>}
        <label className="search"><Search size={21}/><input type="search" placeholder="Buscar por producto, marca, modelo o código" aria-label="Buscar artículos"
          maxLength={120} value={filter} onChange={e=>{search(e.target.value);setKind('');pick(clearChoice);limit(24)}}/></label>
        <div className="filters" role="group" aria-label="Filtrar por subcategoría">{['',...groups].map(g=><button key={g} aria-pressed={subcategory===g} onClick={()=>{choose(g);setDesign('');setKind('');pick(clearChoice);limit(24)}}>{g||'Todos'}</button>)}</div>
        {fast&&carousel?(strip.length>0||currentDesign?<details className={styles.designFilter} key={subcategory}>
          <summary>Fotos por diseño · {currentDesign?commercialName(strip.find(d=>d.key===currentDesign)?.title??'Revisar filtro'):'Todos ('+strip.length+')'}</summary>
          {carousel}
        </details>:null):carousel}
        {advanced&&result.options.length>0&&<div className="clarify">
          <strong>¿Qué querés proteger?</strong>
          <div className="filters">{result.options.map(k=><button key={k} onClick={()=>{pick(clearChoice);setKind(k)}}>{k==='camara'?'Cámara':k==='pantalla'?'Pantalla':'Funda'}</button>)}</div>
        </div>}
        {advanced&&kind&&<button className="link" onClick={()=>{pick(clearChoice);setKind('')}}>{kind==='camara'?'Cámara':kind==='pantalla'?'Pantalla':'Funda'} · Cambiar tipo</button>}
        {info&&!!(info.total||choice.brand||choice.model||choice.focused)&&<FilterBar fast={fast} info={info} choice={choice} change={pick} waiting={refreshing}/>}
        {advanced&&result.updated&&<p role="status">El catálogo se actualizó. Conservamos tu selección y volvimos al inicio.</p>}
        {invalidNotice}
        {quick&&<QuickAdvice data={quick} featured={fast&&explore?info:undefined} catalog={byCode} lines={lines} disabled={frozen||!cart}
          specific={!!(filter.trim()||design||kind||choice.brand||choice.model||choice.expanded||choice.focused)}
          add={p=>change(p.sku,p.step)}/>}
        <div className="found" aria-live="polite">{info?
          (refreshing?'Cargando…':<BrowseSummary fast={fast} info={info} shown={filtered.length} grouped={grouped}/>):<>
          {advanced&&result.more?'Vista parcial · ':''}{filtered.length} {filtered.length===1?'producto':'productos'}{load==='loading'?' · Cargando…':''}
          {quickEnabled&&fast&&filtered.length>0&&<small> · Ingresá cantidades por modelo</small>}</>}</div>
        {load==='failed'&&<p role="alert">No pudimos completar el catálogo. <button className="link" onClick={()=>reload(n=>n+1)}>Reintentar</button></p>}
        {load==='loaded'&&!filtered.length&&(!advanced||!result.options.length)&&<p>
          {quick?.alternatives.length?'Sin disponibilidad para esta búsqueda.':'No encontramos artículos.'} <button className="link" onClick={resetFilters}>Ver todos</button></p>}
        {grouped&&info?<DesignBrowser info={info} choice={choice} change={pick} waiting={refreshing}>
          {variants}</DesignBrowser>:quickEnabled&&fast?variants:
        <div className="gridCards">{filtered.slice(0,advanced?filtered.length:page).map(p=>{
          const n=lines.find(l=>l.sku===p.sku)?.cantidad;
          return <article key={p.sku} className={n?'selected':''}>
            <div className="photo">
              <Photo product={p}/>{n&&<span><Check size={15}/> {n}</span>}
              {p.images&&<button className="inspect" aria-label={'Ver detalle '+p.sku} aria-haspopup="dialog"
                disabled={refreshing} onClick={e=>{warnDetail('');inspect({sku:p.sku,opener:e.currentTarget})}}>
                <Expand size={17}/>
              </button>}
            </div>
            <div className="data">
              <h3>{p.description}</h3>
              <div className="sku">{p.sku} · {p.step===10?'De a 10':'Por unidad'}</div>
              {p.cents!==undefined&&<div className="price">
                <Price cents={p.cents} suffix=" c/u"/><PackPrice cents={p.cents} step={p.step}/>
              </div>}
              <fieldset disabled={frozen||!cart}>{n?stepper(p,n):<button className="add" onClick={()=>change(p.sku,p.step)}><Plus size={18}/> {p.step===10?'Agregar 10':'Agregar'}</button>}</fieldset>
            </div>
          </article>
        })}</div>}
        {advanced&&!fastBrowse&&result.more&&load==='loaded'&&<button className="more" onClick={result.next}>Ver más productos</button>}
        {!advanced&&filtered.length>page&&<button className="more" onClick={()=>limit(page+24)}>Ver más productos</button>}
      </section>
      {drawer&&<button className="shade" aria-label="Cerrar panel" onClick={()=>open(false)}/>}
      <aside ref={container} className={drawer?'shown':''} aria-label="Mi pedido">
        <div className="panelTitle"><ShoppingBag size={22}/><h2>{review?'Revisá tu pedido':'Tu carrito'}</h2>
          <button aria-label="Cerrar carrito" className="close" onClick={()=>open(false)}><X size={21}/></button></div>
        {!demo&&drawer&&<RateNotice refreshKey={review?.expires}/>}
        {!local&&<p role="alert">Tu navegador no permite guardar la selección. Habilitá el almacenamiento antes de salir.</p>}
        {advanced&&undo&&!frozen&&<button className="link" onClick={()=>{if(locked.current)return;save({...fresh(),items:undo});setUndo(null);say('');reload(n=>n+1)}}>Deshacer último cambio</button>}
        {notice&&<div className="notice" role="alert">{notice}</div>}
        {bridgeBlocked&&bridge&&!busy&&<button className="link" onClick={()=>location.reload()}>Volver a verificar el envío</button>}
        {invalidNotice}
        {(uncertain||recheck)&&!demo&&<a className="link" href="/admin/pedidos">Consultar Mis pedidos</a>}
        {order?<div className="empty" role="status"><Check size={33}/><h3>{demo?'Prueba completada':(guestOrder?'Pedido preliminar · Nº ':'Pedido recibido · Nº ')+order}</h3>
          <p>{demo?'No se envió ningún pedido.':guestOrder?pendingNotice(stage):'Registramos tu pedido preliminar para su procesamiento.'}</p>
          {guestOrder&&process.env.NEXT_PUBLIC_GUEST_NOTICES_V163==='1'&&
            (stage?.stage==='pending'?<small>Al habilitar tu cuenta, revisá el correo para crear tu contraseña.</small>:
              ['approved','partial','processed'].includes(stage?.stage??'')&&<a className="link" href="/invitado/activar">Consultar Mis pedidos</a>)}
          <button className="link" onClick={()=>{if(guestOrder&&!bridge)sessionStorage.removeItem(recovery);if(bridge)say('');markGuest(false);done(null);open(false)}}>Volver a la tienda</button></div>:
        !units&&recheck?null:!units?<div className="empty"><ShoppingBag size={35}/><h3>Tu carrito está vacío</h3><p>Agregá un artículo para empezar.</p></div>:
        <>
          <div className="summary" aria-live="polite">{lines.length} {lines.length===1?'artículo':'artículos'} · {count}</div>
          {!!offers.size&&!frozen&&adjusted.length>0&&<button className="link" onClick={()=>{
            if(locked.current)return;
            setUndo(lines);save({...fresh(),items:adjusted});say('Verificá el nuevo importe antes de confirmar.');
          }}>Aplicar cantidades disponibles</button>}
          <div className="rows" tabIndex={advanced?0:undefined} aria-label="Artículos elegidos">{lines.map(l=>{
            const p=byCode.get(l.sku), q=review?.lines.find(row=>row.sku===l.sku);
            const changes=q?[]:issues.filter(d=>d.sku===l.sku);
            const differentPrice=viaErp&&changes.some(d=>d.kind==='price');
            const refreshLine=changes.length>0&&load!=='loaded';
            return <div className="row" key={l.sku}><div className="thumb"><Photo product={q&&q.description!==p?.description?undefined:p}/></div>
              <div className="desc"><b>{q?.description??p?.description??l.sku}</b>{(q||p)&&<small>{l.sku}</small>}
                {changes.map(d=>
                  <small className="notice" key={d.kind}>
                    {d.kind==='price'?(viaErp&&d.unitCents?<Price cents={d.unitCents} prefix="Nuevo precio por unidad " inline/>:'Cambió el precio unitario.'):
                      d.kind==='stock'?(d.offered===0?'Sin unidades para ofrecer.':d.offered?'Podés llevar hasta '+d.offered+' unidades.':'La cantidad solicitada supera la disponible.'):
                      d.kind==='step'?'Ahora se vende de a '+d.step+'.':'No disponible para este pedido.'}
                  </small>)}
                {refreshLine?<small>{load==='failed'?'A verificar':'Actualizando…'}</small>:q?<small><Price prefix={q.cantidad+' × '} cents={q.cents}/></small>:p?<>{p.cents!==undefined&&<small><Price prefix={differentPrice?'Catálogo ':''} cents={p.cents} suffix=" c/u"/></small>}<fieldset disabled={frozen}>{stepper(p,l.cantidad)}</fieldset></>:<small>{load==='loading'?'Cargando…':'No disponible'}</small>}</div>
              <div className="lineTotal">{refreshLine||differentPrice?'':q?money(q.subtotal):p?.cents!==undefined&&l.cantidad%p.step===0?money(l.cantidad*p.cents):''}
                {!review&&<button aria-label={'Quitar '+l.sku} disabled={frozen} onClick={()=>change(l.sku,0)}><Trash2 size={17}/></button>}</div>
            </div>;
          })}</div>
          {missing&&!review&&!recheck&&load==='loaded'&&<p role="alert">{guestMode&&process.env.NEXT_PUBLIC_GUEST_STOCK_V162==='1'?'Al comprar como invitado podés revisar los faltantes.':'Quitá los artículos que ya no están disponibles para continuar.'}</p>}
          <div className="total"><span>Subtotal</span><b>{priceSummary}</b></div>
          {progress&&<QuickProgress amount={amount} minimum={progress.minimumCents} benefits={progress.benefits}/>}
          {recheck?<button disabled={busy||bridgeBlocked} className="action" onClick={()=>submit('revisar')}>Verificar envío anterior</button>:review?<><p>Precios con IVA incluido. Envío aparte. Confirmar envía un pedido preliminar y no genera un cobro.</p>
            {review.minimumCents>review.totalCents&&<p className="notice">Te faltan <Price cents={review.minimumCents-review.totalCents} inline/> para el mínimo de <Price cents={review.minimumCents} inline/>.</p>}
            {!review.canConfirm&&(!viaErp||review.totalCents>=review.minimumCents)&&
              <p>{viaErp?'Por ahora no está habilitado el envío de pedidos.':'La tienda está en modo de prueba. El envío está deshabilitado.'}</p>}
            <button className="action" disabled={busy||bridgeBlocked||!review.canConfirm||review.minimumCents>review.totalCents} onClick={()=>submit('confirmar')}>
              {busy?'Verificando…':uncertain?'Comprobar envío':demo?'Simular confirmación':'Confirmar pedido'}<Check size={19}/></button>
            <button className="edit" disabled={busy||uncertain} onClick={()=>{preview(null);say('');open(false)}}>Volver a editar</button></>:
            demo&&logged?<><p>En la tienda ingresarías con tu cuenta habilitada. Podés simular ese paso sin usar datos personales.</p>
              <button className="action" onClick={()=>submit('revisar',true)}>Simular ingreso habilitado</button>
              <button className="edit" onClick={()=>{login(false);open(false)}}>Seguir eligiendo</button></>:
            <><p>Precios con IVA incluido. Envío aparte. Agregar productos no reserva stock.</p>
              {guestMode&&!account.active&&<button className="action" disabled={!account.ready||frozen||!local||(process.env.NEXT_PUBLIC_GUEST_STOCK_V162==='1'?invalidCodes.length>0||load==='failed':cannotReview)} onClick={()=>checkout(true)}>Comprar como invitado</button>}
              <button className="action" disabled={!account.ready||busy||bridgeBlocked||uncertain||cannotReview||refreshing}
                onClick={()=>account.enabled&&!account.active?account.enter():submit('revisar')}>
                {busy?'Revisando…':guestMode&&!account.active?'Ya tengo cuenta':renewPrices?'Revisar precios actualizados':'Revisar para confirmar'}<ChevronRight size={19}/></button>
              <div className="privacy"><LockKeyhole size={14}/>Guardado en esta pestaña hasta 24 h.</div>
              <button className="edit" disabled={busy||uncertain||bridgeBlocked} onClick={()=>{if(advanced)setUndo(lines);save(fresh());say('');login(false)}}>Vaciar carrito</button></>}
        </>}
      </aside>
    </div>
    {(!!units||!!order)&&!drawer&&<button className="fixedCart" onClick={()=>open(true)}><ShoppingBag size={20}/>
      <span>{order?'Ver resultado':'Ver carrito · '+count}
        {progress?.minimumCents&&amount<progress.minimumCents?
          <small>Faltan <Price cents={progress.minimumCents-amount} inline/> para la primera compra</small>:null}
      </span><b>{order?'':priceSummary}</b></button>}
    {item&&detail&&<GuestGallery key={item.sku} product={item} opener={detail.opener} close={()=>inspect(null)}
      price={item.cents===undefined?undefined:<><Price cents={item.cents} suffix=" c/u"/><PackPrice cents={item.cents} step={item.step}/></>} quantity={chosen} error={detailError}>
      <fieldset disabled={frozen||!cart}>
        {chosen?stepper(item,chosen):<button className="action" onClick={()=>change(item.sku,item.step)}>
          <ShoppingBag size={18}/>Agregar al carrito
        </button>}
      </fieldset>
    </GuestGallery>}
  </main>;
}
