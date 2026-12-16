// 1.6.4 · Orden comercial de las coincidencias disponibles. Solo en servidor.
import type {Pool} from 'mysql2/promise';
import type {GuestProduct} from './guestCatalog';
import {compareAmount,compareUnits,quickWindow,readQuickSales,type Sale} from './guestQuick';

type DB=Pick<Pool,'execute'>;
type Ranking={
  ordered:GuestProduct[]; best:GuestProduct[]; ranked:boolean; from:string; through:string;
  caution:boolean; partial:boolean;
};

// Dos recorridos independientes sobre los mismos SKU. Cada posición se visita
// una vez por recorrido, incluso si ambos órdenes de venta son idénticos.
function cycle(items:GuestProduct[],sales:Map<string,Sale>):GuestProduct[]{
  const products=new Map(items.map(p=>[p.sku,p]));
  const rows:Sale[]=[];
  for(const p of items){
    const row=sales.get(p.sku);
    if(row)rows.push(row);
  }
  if(rows.length<1)return items;
  const byUnits=rows.slice().sort(compareUnits),byAmount=rows.sort(compareAmount);
  const ordered:GuestProduct[]=[];
  function take(source:Sale[],start:number,count:number){
    while(start<source.length&&count>0){
      const sku=source[start++].sku;
      const p=products.get(sku);
      if(!p)continue;
      ordered.push(p);
      products.delete(sku);
      count--;
    }
    return start;
  }
  let u=0,a=0;
  while(u<byUnits.length||a<byAmount.length){
    u=take(byUnits,u,3);
    a=take(byAmount,a,2);
  }
  // Sin una venta válida el artículo sigue visible, en el orden del buscador.
  return ordered.concat([...products.values()]);
}

const design=(p:GuestProduct)=>p.designKey?JSON.stringify([p.category,p.designKey]):p.sku;

async function rank(db:DB,available:readonly GuestProduct[],grouped:boolean):Promise<Ranking>{
  const catalog=new Map<string,GuestProduct>();
  for(const p of available)if(!catalog.has(p.sku))catalog.set(p.sku,p);
  const items=[...catalog.values()];
  const window=quickWindow(Date.now());
  const fallback=():Ranking=>({ordered:items,best:[],ranked:false,...quickWindow(Date.now()),caution:false,partial:false});
  if(!items.length||items.length!==available.length)return fallback();
  const rows=await readQuickSales(db,[...catalog.keys()],window.from,window.through).catch(()=>[]);
  if(!rows.length)return fallback();
  const sales=new Map(rows.map(row=>[row.sku,row]));
  let ordered=cycle(items,sales);
  // 1.6.7 · Destacados del conjunto filtrado antes de agrupar. El ciclo
  // añade al final referencias sin venta, que no deben completar el podio.
  const best=ordered.slice(0,5).filter(p=>sales.has(p.sku));
  if(grouped){
    // Primero los diseños según la primera aparición global. Dentro de cada
    // diseño se repite 3 + 2 sin consultar el ERP por cada grupo.
    const groups=new Map<string,GuestProduct[]>();
    for(const p of ordered){
      const key=design(p);
      if(!groups.has(key))groups.set(key,[]);
    }
    for(const p of items)groups.get(design(p))!.push(p);
    ordered=[...groups.values()].flatMap(group=>cycle(group,sales));
  }
  if(window.through!==quickWindow(Date.now()).through)return fallback();
  return {ordered,best,ranked:true,...window,caution:false,partial:rows.some(r=>!r.full)};
}

export function rankAvailable(db:DB,available:readonly GuestProduct[]):Promise<Ranking>{
  return rank(db,available,false);
}

export function rankByDesign(db:DB,available:readonly GuestProduct[]):Promise<Ranking>{
  return rank(db,available,true);
}
