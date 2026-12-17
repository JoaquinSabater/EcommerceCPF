// 1.6.13 · Pedido rápido usa el mismo orden en filtros y resultados.
import type {GuestProduct} from './guestCatalog';

export type Design={title:string;category:string;key:string};
const natural=new Intl.Collator('es',{numeric:true,sensitivity:'base'}).compare;
const designPrefix=/^(?:(?:protector(?:es)?|fundas?)\s+)?dise[ñn]o\s+(?:n(?:ro)?[.º°]*\s*|#\s*)?\d+\s*[-–—:]\s*/i;

// Solo se quita el prefijo numerado y delimitado si queda un nombre comercial.
// El título del catálogo, sus sufijos y el SKU del pedido se conservan intactos.
export function commercialName(title:string):string{
  const name=title.trim();
  return name.replace(designPrefix,'')||name;
}

// El filtro del ERP distingue etiquetas exactas. Desempatar antes del diseño
// para que dos subcategorías parecidas nunca se intercalen ni se fusionen.
export function compareCategory(a:string,b:string):number{
  return a===b?0:natural(a,b)||a.localeCompare(b,'es')||(a<b?-1:1);
}

export function compareDesign(a:Design,b:Design):number{
  return compareCategory(a.category,b.category)||
    natural(commercialName(a.title),commercialName(b.title))||
    natural(a.title,b.title)||a.key.localeCompare(b.key,'es');
}

export function designsByCategory<T extends Design>(designs:readonly T[]){
  const groups=new Map<string,T[]>();
  for(const d of [...designs].sort(compareDesign)){
    const list=groups.get(d.category);
    if(list)list.push(d);
    else groups.set(d.category,[d]);
  }
  return groups;
}

export function compareVariant(a:GuestProduct,b:GuestProduct):number{
  return natural(a.brand,b.brand)||natural(a.model,b.model)||
    natural(a.sku,b.sku)||a.sku.localeCompare(b.sku,'es');
}
