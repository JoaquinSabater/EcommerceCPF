import {useEffect,useState} from 'react';
import type {GuestCatalogs,GuestLocalities} from '@/lib/guestRegistration';

async function catalog(query:string,signal:AbortSignal){
  const response=await fetch('/api/invitado/catalogos'+query,{
    method:'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])
  });
  if(!response.ok)throw Error('Catálogo no disponible');
  return response.json();
}

function valid<T extends {id:number}>(rows:T[],label:(row:T)=>string){
  return Array.isArray(rows)&&rows.length>0&&new Set(rows.map(r=>r.id)).size===rows.length&&
    rows.every(r=>Number.isSafeInteger(r.id)&&r.id>0&&typeof label(r)==='string'&&label(r).trim());
}

export function useGuestCatalogs(province:number){
  const [base,setBase]=useState<GuestCatalogs|null>(null);
  const [cities,setCities]=useState<GuestLocalities['localidades']>([]);
  const [failed,setFailed]=useState(false);
  const [cityFailed,setCityFailed]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(base)return;
    const ctrl=new AbortController();
    setFailed(false);
    catalog('',ctrl.signal).then((data:GuestCatalogs)=>{
      if(!valid(data.provincias,p=>p.nombre)||!valid(data.iva,i=>i.descripcion))throw Error();
      if(!ctrl.signal.aborted)setBase(data);
    }).catch(()=>{if(!ctrl.signal.aborted)setFailed(true)});
    return ()=>ctrl.abort();
  },[base,attempt]);

  useEffect(()=>{
    setCities([]);setCityFailed(false);
    if(!province)return;
    const ctrl=new AbortController();
    catalog('?provincia_id='+province,ctrl.signal).then(({localidades}:GuestLocalities)=>{
      if(!valid(localidades,c=>c.nombre)||!localidades.every(c=>c.provincia_id===province&&
        (c.codigopostal===null||typeof c.codigopostal==='string')))throw Error();
      if(!ctrl.signal.aborted)setCities(localidades);
    }).catch(()=>{if(!ctrl.signal.aborted)setCityFailed(true)});
    return ()=>ctrl.abort();
  },[province,attempt]);

  return {provincias:base?.provincias??[],iva:base?.iva??[],
    localidades:cities[0]?.provincia_id===province?cities:[],
    error:failed?'No pudimos cargar las provincias y las condiciones de IVA.':
      cityFailed?'No pudimos cargar las localidades de la provincia elegida.':'',
    retry:()=>retry(n=>n+1)};
}
