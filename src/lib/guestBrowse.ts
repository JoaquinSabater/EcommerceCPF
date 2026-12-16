// 1.6.4 · Los filtros y los diseños representan todo el resultado disponible.
// Los indicadores del ERP quedan en el servidor. El comprador recibe rótulos y conteos.
import type {Pool} from 'mysql2/promise';
import type {GuestProduct} from './guestCatalog';
import {modelOptions} from './catalogSearch';
import {rankAvailable} from './guestRanking164';
import {quickWindow} from './guestQuick';
import {compareVariant} from './guestAlphabet';

export type BrowseQuery={explorar?:true; rapido?:true; filtroMarca?:string; filtroModelo?:string; filtroDiseno?:string; abrir?:string};
export type BrowseInfo={
  total:number; brands:string[]; models:string[]; best:GuestProduct[];
  designOptions?:{key:string;title:string;category:string}[];
  designs:{key:string;title:string;category:string;image:string|null;count:number}[];
  ranked:boolean; from:string; through:string; caution:boolean; partial:boolean;
};
const byName=new Intl.Collator('es',{numeric:true,sensitivity:'base'});
const labels=(values:string[])=>[...new Set(values)].sort(byName.compare);
export async function browseAvailable(
  db:Pick<Pool,'execute'>,rows:GuestProduct[],query:BrowseQuery,
  stock:ReadonlyMap<string,boolean>,check:(keys:string[])=>Promise<void>
){
  for(let i=0;i<rows.length;i+=400)await check(rows.slice(i,i+400).map(p=>p.sku));
  const live=rows.filter(p=>stock.get(p.sku));
  const inDesign=(p:GuestProduct)=>!query.rapido||!query.filtroDiseno||p.designKey===query.filtroDiseno;
  const brands=labels(live.filter(inDesign).map(p=>p.brand));
  const selectedBrand=query.filtroMarca?live.filter(p=>p.brand===query.filtroMarca):live;
  const choices=new Map<string,string[]>();
  for(const p of selectedBrand)if(!choices.has(p.model))choices.set(p.model,modelOptions(p.model));
  const models=labels([...new Set(selectedBrand.filter(inDesign).map(p=>p.model))].flatMap(m=>choices.get(m)!));
  const candidates=query.filtroModelo?
    selectedBrand.filter(p=>choices.get(p.model)!.includes(query.filtroModelo!)):selectedBrand;
  // Las opciones siguen accesibles aunque se elija un diseño. Los destacados
  // y el total respetan el filtro antes de calcular el orden de venta.
  const matches=query.filtroDiseno?candidates.filter(p=>p.designKey===query.filtroDiseno):candidates;
  // Pedido rápido necesita el índice aunque la exploración comercial esté apagada.
  // En ese caso no se activa el ranking de fichas ni se publican destacados nuevos.
  const {ordered,...period}=query.explorar?await rankAvailable(db,matches):
    {ordered:matches,best:[],ranked:false,...quickWindow(Date.now()),caution:false,partial:false};
  const groups=new Map<string,BrowseInfo['designs'][number]>();
  for(const p of ordered){
    const key=p.designKey;
    if(!key)throw Error('Falta identidad de diseño');
    const group=groups.get(key);
    if(group){
      if(group.title!==p.title||group.category!==p.category)throw Error('Diseño ambiguo');
      group.count++;
      group.image??=p.image;
    }else groups.set(key,{key,title:p.title,category:p.category,image:p.image,count:1});
  }
  const browse:BrowseInfo={brands,models,designs:[...groups.values()],total:ordered.length,...period};
  if(query.filtroDiseno){
    const options=new Map<string,{key:string;title:string;category:string}>();
    for(const p of candidates)if(p.designKey&&!options.has(p.designKey))
      options.set(p.designKey,{key:p.designKey,title:p.title,category:p.category});
    browse.designOptions=[...options.values()];
  }
  // Un cambio de stock puede hacer desaparecer el grupo abierto. En ese caso
  // se muestra el listado actualizado y nunca se vuelca otra variante bajo su título.
  const expanded=ordered.length>24&&query.abrir&&groups.has(query.abrir)?query.abrir:
    query.rapido&&groups.size===1?ordered[0].designKey:undefined;
  // Ordenar todo el diseño antes del corte de página evita que A2 quede
  // después de A10 si las dos variantes pertenecen a tandas distintas.
  const result=expanded?ordered.filter(p=>p.designKey===expanded).sort(compareVariant):ordered;
  return {browse,result};
}
