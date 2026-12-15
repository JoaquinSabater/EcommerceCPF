// 1.5.8 · Solo para el buscador del servidor. El diseño es el ítem del ERP,
// nunca el nombre, el modelo, el prefijo del SKU ni una promoción de portada.
import {createHash} from 'node:crypto';
import type {GuestProduct} from './guestCatalog';

export type DesignOption={key:string;title:string;image:string|null};

export function guestDesignKey(family:string,id:number){
  if(!Number.isSafeInteger(id)||id<1)throw Error('Diseño sin identificar');
  return createHash('sha256').update(JSON.stringify(['diseno',family,id])).digest('hex').slice(0,32);
}

export async function guestDesigns(index:ReadonlyMap<string,GuestProduct>,itemOf:ReadonlyMap<string,number>,
  family:string,stock:ReadonlyMap<string,boolean>,check:(skus:string[])=>Promise<void>){
  const variants=new Map<number,GuestProduct[]>();
  for(const p of index.values()){
    if(p.category!==family)continue;
    const id=itemOf.get(p.sku);
    if(!id||!Number.isSafeInteger(id)||id<1)throw Error('Diseño sin identificar');
    const list=variants.get(id);
    if(list)list.push(p);
    else variants.set(id,[p]);
  }
  // Primero un modelo por diseño. Solo si falta stock se consultan las demás
  // variantes de ese diseño, en lotes. La primera página nunca limita la tira.
  const pending=[...variants.values()];
  const inspect=async(ids:string[])=>{
    for(let i=0;i<ids.length;i+=400)await check(ids.slice(i,i+400));
  };
  await inspect(pending.map(list=>list[0].sku));
  await inspect(pending.flatMap(list=>stock.get(list[0].sku)?[]:list.slice(1).map(p=>p.sku)));
  const options:DesignOption[]=[],keys=new Map<number,string>();
  const seen=new Set<string>();
  for(const [id,list] of variants){
    const p=list.find(row=>stock.get(row.sku));
    if(!p)continue;
    const key=guestDesignKey(family,id);
    if(seen.has(key))throw Error('Diseños ambiguos');
    seen.add(key);
    keys.set(id,key);
    options.push({key,title:p.title,image:p.image});
  }
  options.sort((a,b)=>a.title.localeCompare(b.title,'es',{numeric:true})||a.key.localeCompare(b.key));
  return {keys,options};
}
