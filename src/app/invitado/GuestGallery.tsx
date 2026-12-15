'use client';
import {useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {ChevronLeft,ChevronRight,Package,X,ZoomIn,ZoomOut} from 'lucide-react';
import type {GuestProduct} from '@/lib/guestCatalog';
import css from './guestGallery.module.css';

type Point={x:number;y:number};
type View=Point&{scale:number};
type Gesture={anchor:Point;view:View;distance:number;swipe:boolean};
const origin:View={x:0,y:0,scale:1};
const clamp=(n:number,max:number)=>Math.min(max,Math.max(-max,n));
const center=(a:Point,b:Point)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const distance=(a:Point,b:Point)=>Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));

type Props={
  product:GuestProduct;
  price?:string;
  quantity?:number;
  error:string;
  opener:HTMLButtonElement;
  close:()=>void;
  children:ReactNode;
};

// Como en DetalleMobile y DetalleDesktop, recorrido circular y deslizamiento de
// 50 px. En invitado se usan exclusivamente las imágenes y el precio del SKU
// proyectado por el servidor. El diálogo no consulta las rutas de administración.
export default function GuestGallery({product:p,price,quantity,error,opener,close,children}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const frame=useRef<HTMLDivElement>(null);
  const [selected,select]=useState('');
  const [failed,fail]=useState<string[]>([]);
  const [loaded,ready]=useState('');
  const [view,move]=useState(origin);
  const pointers=useRef(new Map<number,Point>());
  const gesture=useRef<Gesture|null>(null);
  const photos=(p.images??[]).filter(url=>!failed.includes(url));
  const index=Math.max(photos.indexOf(selected),0);
  const current=photos[index];

  useLayoutEffect(()=>{
    const node=dialog.current!,root=document.documentElement;
    const {scrollX:left,scrollY:top}=window;
    const {overflow,scrollbarGutter}=root.style;
    if(root.clientWidth<window.innerWidth)root.style.scrollbarGutter='stable';
    root.style.overflow='hidden';
    node.showModal();
    return ()=>{
      node.close();
      root.style.overflow=overflow;
      root.style.scrollbarGutter=scrollbarGutter;
      if(opener.isConnected)opener.focus({preventScroll:true});
      window.scrollTo({top,left,behavior:'instant'});
    };
  },[opener]);

  function show(url:string){
    move(origin);
    pointers.current.clear();
    gesture.current=null;
    select(url);
  }
  function navigate(step:number){
    if(photos.length>1)show(photos[(index+step+photos.length)%photos.length]);
  }
  function zoom(n:number,initial=view,anchor:Point=origin,target=anchor){
    const el=frame.current;
    if(!el)return;
    const scale=Math.max(1,Math.min(4,n));
    const ratio=scale/initial.scale;
    // Anclar la ampliación al punto medio de los dedos y limitar el arrastre.
    move({scale,
      x:clamp(target.x-(anchor.x-initial.x)*ratio,el.clientWidth*(scale-1)/2),
      y:clamp(target.y-(anchor.y-initial.y)*ratio,el.clientHeight*(scale-1)/2)});
  }
  function point(e:PointerEvent<HTMLDivElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    return {x:e.clientX-rect.left-rect.width/2,y:e.clientY-rect.top-rect.height/2};
  }
  function start(e:PointerEvent<HTMLDivElement>){
    if(e.button!==0||pointers.current.size>=2)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId,point(e));
    const [a,b]=pointers.current.values();
    gesture.current=b?{anchor:center(a,b),distance:distance(a,b),view,swipe:false}:
      {anchor:a,distance:0,view,swipe:view.scale===1};
  }
  function drag(e:PointerEvent<HTMLDivElement>){
    const g=gesture.current;
    if(!g||!pointers.current.has(e.pointerId))return;
    pointers.current.set(e.pointerId,point(e));
    const [a,b]=pointers.current.values();
    if(b&&g.distance)zoom(g.view.scale*distance(a,b)/g.distance,g.view,g.anchor,center(a,b));
    else if(!g.swipe)zoom(g.view.scale,g.view,g.anchor,a);
  }
  function finish(e:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(e.pointerId))return;
    const g=gesture.current;
    const [remaining]=pointers.current.values();
    gesture.current=remaining?{anchor:remaining,distance:0,view,swipe:false}:null;
    if(!g?.swipe||e.type!=='pointerup')return;
    const end=point(e),dx=end.x-g.anchor.x;
    if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(end.y-g.anchor.y))navigate(dx<0?1:-1);
  }

  return <dialog ref={dialog} aria-labelledby="guest-detail-title" className={css.dialog}
    onClick={e=>{if(e.target===e.currentTarget)close()}}
    onCancel={e=>{e.preventDefault();close()}}
    onKeyDown={e=>{
      if(e.key==='Escape')e.stopPropagation();
      if(e.target instanceof HTMLInputElement||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        e.preventDefault();navigate(e.key==='ArrowRight'?1:-1);
      }
    }}>
    <div className={css.shell}>
      <div className={css.bar}>
        <strong>{p.category}</strong>
        <button aria-label="Cerrar detalle" onClick={close}><X size={22}/></button>
      </div>
      <div className={css.content}>
        <div className={css.gallery}>
          {current?<div className={css.viewer}>
            <div ref={frame} className={css.frame} data-zoomed={view.scale>1}
              onPointerDown={start} onPointerMove={drag} onPointerUp={finish}
              onPointerCancel={finish} onLostPointerCapture={finish}
              onDoubleClick={()=>zoom(view.scale===1?2:1)}>
              {loaded!==current&&<small>Cargando foto…</small>}
              <img key={current} src={current} draggable={false} data-main-photo="" data-zoom={view.scale}
                alt={p.description+' · Foto '+(index+1)} referrerPolicy="no-referrer"
                style={{transform:'translate('+view.x+'px,'+view.y+'px) scale('+view.scale+')'}}
                onLoad={()=>ready(current)} onError={()=>{fail(prev=>[...prev,current]);show('')}}/>
            </div>
            {photos.length>1&&<>
              <button className={css.back} aria-label="Foto anterior" onClick={()=>navigate(-1)}><ChevronLeft/></button>
              <button className={css.forward} aria-label="Foto siguiente" onClick={()=>navigate(1)}><ChevronRight/></button>
            </>}
            <div className={css.tools}>
              <span aria-live="polite">{index+1} de {photos.length}</span>
              <button disabled={view.scale<=1} aria-label="Reducir foto" onClick={()=>zoom(view.scale-.5)}><ZoomOut size={19}/></button>
              <button aria-label="Restablecer zoom" onClick={()=>move(origin)}>{Math.round(view.scale*100)}%</button>
              <button disabled={view.scale>=4} aria-label="Ampliar foto" onClick={()=>zoom(view.scale+.5)}><ZoomIn size={19}/></button>
            </div>
          </div>:<div className={css.missing}><Package size={36}/>Sin foto disponible</div>}
          {photos.length>1&&<div className={css.thumbs}>
            {photos.map((url,i)=><button key={url} aria-label={'Ver foto '+(i+1)} aria-pressed={index===i}
              onClick={()=>show(url)}>
              <img src={url.replace('c_limit,w_1600/','c_limit,w_160/')} alt={String(i+1)} referrerPolicy="no-referrer"/>
            </button>)}
          </div>}
        </div>
        <div className={css.text}>
          <h2 id="guest-detail-title">{p.title}</h2>
          <strong>{p.brand} {p.model}</strong>
          <small>SKU {p.sku}</small>
          {p.commercial&&<p>{p.commercial}</p>}
        </div>
      </div>
      <div className={css.footer}>
        {error&&<div role="alert">{error}</div>}
        <div>
          {price?<strong>{price} <small>c/u</small></strong>:<strong>Precio al ingresar</strong>}
          <small>{p.step===10?'De a 10':'Por unidad'}</small>
        </div>
        <div>
          <span className={css.cartStatus} role="status">{quantity?quantity+(quantity===1?' unidad':' unidades')+' en el carrito':''}</span>
          {children}
        </div>
      </div>
    </div>
  </dialog>;
}
