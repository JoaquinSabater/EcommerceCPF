'use client';
import {useEffect,useRef,useState} from 'react';
import type {GuestProduct} from '@/lib/guestCatalog';
import type {DesignOption} from '@/lib/guestDesigns';
import type {GuestQuick} from '@/lib/guestQuick';
import type {BrowseInfo} from '@/lib/guestBrowse';
import {completeFamily,unpack} from '@/lib/guestFamily';

type Page = {
  products: (GuestProduct & {detail?:number})[];
  details?: Pick<GuestProduct,'commercial'|'images'>[];
  picks: GuestProduct[]; next: string|null;
  revision: string; groups: string[]; aclaracion: string[];
  designs?:DesignOption[];
  browse?:BrowseInfo;
  quick?:GuestQuick;
};
type Result={
  load:'loading'|'loaded'|'failed'; revision:string; rows:GuestProduct[]; all:GuestProduct[];
  groups:string[]; options:string[]; more:string|null; updated:boolean; key:string;
  family:string; designs:DesignOption[];
  browse?:BrowseInfo;
  quick?:GuestQuick;
};
const empty:Result={load:'loading',revision:'',rows:[],all:[],groups:[],options:[],more:null,updated:false,key:'',family:'',designs:[]};

export function useGuestResults(enabled:boolean, cart:{items:{sku:string}[]}|null,
  q:string, familia:string, tipo:string, retry:number,diseno='',explore=false,brand='',model='',expanded='',focused='',fast=false){
  const [result,set]=useState<Result>(empty);
  const [request,begin]=useState<{key:string;cursor:string}|null>(null);
  const selection=useRef<string[]>([]);
  useEffect(()=>{selection.current=cart?.items.map(l=>l.sku)??[]},[cart]);
  const ready=!!cart;
  const key=JSON.stringify([q,familia,tipo,retry,diseno,explore,brand,model,expanded,focused,fast]);
  const cursor=request?.key===key?request.cursor:null;
  useEffect(()=>{
    if(!enabled||!ready)return;
    const ctrl=new AbortController();
    const current=()=>!ctrl.signal.aborted;
    set(prev=>({...prev,load:'loading',key,quick:undefined,options:[],rows:cursor?prev.rows:[],more:null,updated:false}));
    const stale=new Error('Cambió el catálogo');
    const requested=selection.current;
    async function read(pointer:string|null):Promise<Page>{
      const r=await fetch('/api/invitado/productos',{
        method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({q,familia,tipo,diseno:diseno||undefined,cursor:pointer??undefined,seleccion:requested,
          explorar:explore||undefined,rapido:fast||undefined,
          ...(explore||fast?{filtroMarca:brand||undefined,filtroModelo:model||undefined,abrir:expanded||undefined,filtroDiseno:focused||undefined}:{})}),
        signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(20000)])
      });
      ctrl.signal.throwIfAborted();
      if(pointer&&r.status===409)throw stale;
      if(!r.ok)throw Error();
      return r.json();
    }
    async function run(pointer:string|null,refreshed=false):Promise<void>{
      let page:Page,visible:GuestProduct[];
      try{
        const first=await read(pointer);
        if(fast)({page,rows:visible}=await completeFamily(first,expanded,read));
        else{page=first;visible=unpack(first)}
      }catch(err){
        if(err!==stale||refreshed||!current())throw err;
        // Descartar la tanda completa y reintentar una sola vez desde el inicio.
        set(prev=>({...prev,rows:[],all:[],more:null}));
        return run(null,true);
      }
      // Evitar presentar la primera página como catálogo si falta el índice.
      if(explore&&(!page.browse||!Array.isArray(page.browse.designs)||
        page.browse.designs.reduce((n,d)=>n+d.count,0)!==page.browse.total))throw Error();
      if(!current())return;
      set(prev=>{
        const append=pointer!==null&&prev.revision===page.revision&&prev.key===key;
        if(pointer&&!append)return {...prev,load:'failed',more:null};
        // La versión identifica la lista y las fichas. El stock puede haber cambiado.
        // Mantener la línea en el carrito, pero no su precio o disponibilidad anterior.
        const rechecked=new Set(requested);
        for(const p of page.picks)rechecked.delete(p.sku);
        const rows=append?[...prev.rows.filter(p=>!rechecked.has(p.sku)),...visible]:visible;
        const all=new Map(rows.map(p=>[p.sku,p]));
        if(all.size!==rows.length)return {...prev,load:'failed',more:null};
        for(const p of page.picks)if(!all.has(p.sku))all.set(p.sku,p);
        // Las sugerencias pueden estar fuera de la página. Nunca reemplazan
        // el precio o el detalle de un artículo ya cotejado para el carrito.
        for(const p of page.browse?.best??[])if(!all.has(p.sku)&&!rechecked.has(p.sku))all.set(p.sku,p);
        const quick=page.quick;
        if(quick){
          const suggested=[...quick.top,...quick.more,...quick.alternatives.flatMap(a=>a.options)];
          for(const p of suggested)if(!all.has(p.sku)&&!rechecked.has(p.sku))all.set(p.sku,p);
        }
        return {key,load:'loaded',rows,all:[...all.values()],revision:page.revision,
          family:familia,designs:page.designs??[],quick,browse:page.browse,
          groups:page.groups,options:page.aclaracion,more:fast?null:page.next,updated:refreshed};
      });
    }
    const timer=setTimeout(()=>run(cursor).catch(()=>{
      if(current())set(prev=>({...prev,load:'failed',more:null}));
    }),q&&!cursor&&!expanded&&!brand&&!model?180:0);
    return ()=>{ctrl.abort();clearTimeout(timer)};
  },[enabled,ready,q,familia,tipo,key,cursor,diseno,explore,brand,model,expanded,focused,fast]);
  // El cursor de una búsqueda anterior no vale al volver al mismo texto.
  useEffect(()=>{begin(prev=>prev?.key===key?prev:null)},[key]);
  function next(){
    if(result.more&&result.key===key)begin({key,cursor:result.more});
  }
  return {...result,loadingNew:enabled&&result.key!==key,
    quick:result.key===key&&result.load==='loaded'?result.quick:undefined,
    designs:result.family===familia&&result.load!=='failed'?result.designs:[],next};
}
