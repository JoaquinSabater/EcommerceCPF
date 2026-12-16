// 1.6.4 · Los filtros y los diseños representan todo el resultado disponible.
// Los indicadores del ERP quedan en el servidor. El comprador recibe rótulos y conteos.
import type {Pool} from 'mysql2/promise';
import type {GuestProduct} from './guestCatalog';
import {modelOptions} from './catalogSearch';
import {rankAvailable,rankByDesign} from './guestRanking164';

export type BrowseQuery={explorar?:true; filtroMarca?:string; filtroModelo?:string; abrir?:string};
export type BrowseInfo={
  total:number; brands:string[]; models:string[];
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
  const brands=labels(live.map(p=>p.brand));
  const selectedBrand=query.filtroMarca?live.filter(p=>p.brand===query.filtroMarca):live;
  const choices=new Map<string,string[]>();
  for(const p of selectedBrand)if(!choices.has(p.model))choices.set(p.model,modelOptions(p.model));
  const models=labels([...choices.values()].flat());
  const matches=query.filtroModelo?
    selectedBrand.filter(p=>choices.get(p.model)!.includes(query.filtroModelo!)):selectedBrand;
  const {ordered,...period}=await (query.abrir?rankByDesign:rankAvailable)(db,matches);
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
  // Un cambio de stock puede hacer desaparecer el grupo abierto. En ese caso
  // se muestra el listado actualizado y nunca se vuelca otra variante bajo su título.
  const expanded=query.abrir&&groups.has(query.abrir)&&ordered.length>24;
  return {browse, result:expanded?ordered.filter(p=>p.designKey===query.abrir):ordered};
}
