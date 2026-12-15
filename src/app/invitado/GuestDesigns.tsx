'use client';
import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import {Check,ChevronLeft,ChevronRight,LayoutGrid,Package} from 'lucide-react';
import type {DesignOption} from '@/lib/guestDesigns';
import styles from './guestDesigns.module.css';

function Thumb({src}:{src:string|null}){
  const [error,failed]=useState(false);
  if(!src||error)return <Package size={25} aria-hidden/>;
  return <img alt="" src={src} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    width={62} height={62} onError={()=>failed(true)}/>;
}

type Props={options:DesignOption[];value:string;onChange:(key:string)=>void;pending:boolean};
export default function GuestDesigns({options,value,onChange,pending}:Props){
  const track=useRef<HTMLDivElement>(null);
  const id=useId();
  const [edges,update]=useState({left:false,right:false});
  const missing=!!value&&!options.some(d=>d.key===value);
  const visible=options.length>0||!!value;
  useEffect(()=>{
    const node=track.current;
    if(!node)return;
    const measure=()=>{
      const left=node.scrollLeft>2,right=node.scrollLeft+node.clientWidth<node.scrollWidth-2;
      update(old=>old.left===left&&old.right===right?old:{left,right});
    };
    measure();
    const resize=new ResizeObserver(measure);
    resize.observe(node);
    node.addEventListener('scroll',measure,{passive:true});
    return ()=>{resize.disconnect();node.removeEventListener('scroll',measure)};
  },[options,visible]);
  function move(direction:number){
    const node=track.current;
    if(node)node.scrollBy({left:direction*Math.max(96,node.clientWidth-100),behavior:'auto'});
  }
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    const node=track.current;
    if(!node)return;
    const buttons=Array.from(node.querySelectorAll('button'));
    const i=buttons.indexOf(event.target as HTMLButtonElement);
    if(i<0)return;
    let index=i;
    switch(event.key){
      case 'ArrowLeft': index=Math.max(0,i-1);break;
      case 'ArrowRight': index=Math.min(buttons.length-1,i+1);break;
      case 'Home': index=0;break;
      case 'End': index=buttons.length-1;break;
      case 'Escape': index=0;onChange('');break;
      default:return;
    }
    event.preventDefault();
    buttons[index].focus({preventScroll:true});
    buttons[index].scrollIntoView({block:'nearest',inline:'nearest'});
  }
  if(!visible)return null;
  const selected=options.find(d=>d.key===value);
  const repeated=new Map<string,number>();
  for(const d of options)repeated.set(d.title,(repeated.get(d.title)??0)+1);
  const occurrence=new Map<string,number>();
  return <div className={styles.panel} role="group" aria-label="Filtrar por diseño">
    <div className={styles.heading}>
      <strong>Diseños</strong>
      {selected&&<button className={styles.clear} type="button" onClick={()=>onChange('')}>Quitar filtro</button>}
      {(edges.left||edges.right)&&<div className={styles.arrows}>
        <button type="button" aria-label="Diseños anteriores" aria-controls={id} disabled={!edges.left}
          onClick={()=>move(-1)}><ChevronLeft size={18}/></button>
        <button type="button" aria-label="Diseños siguientes" aria-controls={id} disabled={!edges.right}
          onClick={()=>move(1)}><ChevronRight size={18}/></button>
      </div>}
    </div>
    <div className={styles.track} ref={track} id={id} onKeyDown={navigate}>
      <button type="button" aria-label="Todos los diseños" aria-pressed={!value} tabIndex={!selected?0:-1}
        onClick={()=>onChange('')}>
        <span className={styles.picture}><LayoutGrid size={25}/></span>
        <span className={styles.name}>Todos</span>
      </button>
      {options.map(d=>{
        const active=d.key===value;
        const n=(occurrence.get(d.title)??0)+1;
        occurrence.set(d.title,n);
        const title=(repeated.get(d.title)??0)>1?d.title+' ('+n+')':d.title;
        return <button key={d.key} type="button" aria-label={title} title={title}
          aria-pressed={active} tabIndex={active?0:-1}
          onClick={()=>onChange(active?'':d.key)}>
          <span className={styles.picture}><Thumb key={d.image??''} src={d.image}/>
            {active&&<span className={styles.tick}><Check size={14} strokeWidth={3}/></span>}
          </span>
          <span className={styles.name}>{title}</span>
        </button>;
      })}
    </div>
    {missing&&!pending&&<p role="status">Este diseño ya no está disponible. Elegí otro o volvé a Todos.</p>}
  </div>;
}
