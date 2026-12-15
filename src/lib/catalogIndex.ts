// Solo servidor. El archivo privado es una proyección revisada, sin clientes, precios ni stock.
// La huella identifica la edición elegida por el responsable. No reemplaza su aprobación.
import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import type {SearchItem} from './catalogSearch';

const known=new Set(['camara','pantalla','funda','tablet','cable','cargador','auricular','otro']);
type Identity=Pick<SearchItem,'sku'|'title'|'model'|'brand'|'category'>;
type Rule=Identity & {kind:string};
type Index={edition:string;apply:<T extends Identity>(p:T)=>T & {kind?:string}};
const fields=['sku','title','model','brand','category','kind'] as const;
const plain=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=255&&v.trim()===v&&!/[<>\u0000-\u001f]/.test(v);
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
const original:Index={edition:'base-151',apply:p=>p};
export function parseIndex(data:Buffer,expected:string):Index {
  if(!data.length||data.length>8*1024*1024||hash(data)!==expected)throw Error('Edición no verificada');
  const file=JSON.parse(data.toString('utf8'));
  if(file?.schema!==1||file?.status!=='approved'||!plain(file.version)||
      !Array.isArray(file.rules)||!file.rules.length||file.rules.length>10000)throw Error('Índice no aprobado');
  const map=new Map<string,Rule>();
  for(const rule of file.rules){
    if(!rule||Object.keys(rule).length!==fields.length||!fields.every(k=>plain(rule[k]))||
       !/^[A-Z0-9]{7,30}$/.test(rule.sku)||!known.has(rule.kind)||map.has(rule.sku))throw Error('Ficha inconsistente');
    map.set(rule.sku,rule);
  }
  return {edition:expected,apply(p){
    const rule=map.get(p.sku);
    if(!rule)return p;
    // Ante una diferencia de identidad, retirar la clasificación y permitir la consulta literal.
    const match=rule.title===p.title&&rule.model===p.model&&rule.brand===p.brand&&rule.category===p.category;
    return {...p,kind:match?rule.kind:'otro'};
  }};
}

let last:Index|undefined;
export function catalogIndex():Index{
  const location=process.env.GUEST_INDEX_FILE,expected=process.env.GUEST_INDEX_SHA256;
  if(!location&&!expected)return original;
  if(!location||!isAbsolute(location)||!expected||!/^[a-f0-9]{64}$/.test(expected))throw Error('Falta identificar la edición');
  if(last?.edition===expected)return last;
  const stat=statSync(location);
  if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Índice no disponible');
  last=parseIndex(readFileSync(location),expected);
  return last;
}
