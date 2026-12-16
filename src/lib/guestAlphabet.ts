// 1.6.7 · Misma comparación en la lista de diseños y en las páginas de modelos.
import type {GuestProduct} from './guestCatalog';

type Design={title:string;category:string;key:string};
const natural=new Intl.Collator('es',{numeric:true,sensitivity:'base'}).compare;
const designPrefix=/^(?:(?:protector(?:es)?|fundas?)\s+)?dise[ñn]o\s+(?:n(?:ro)?[.º°]*\s*|#\s*)?\d+\s*[-–—:]\s*/i;

// Solo se quita el prefijo numerado y delimitado si queda un nombre comercial.
// El título del catálogo, sus sufijos y el SKU del pedido se conservan intactos.
export function commercialName(title:string):string{
  const name=title.trim();
  return name.replace(designPrefix,'')||name;
}

export function compareDesign(a:Design,b:Design):number{
  return natural(commercialName(a.title),commercialName(b.title))||
    natural(a.category,b.category)||natural(a.title,b.title)||a.key.localeCompare(b.key,'es');
}

export function compareVariant(a:GuestProduct,b:GuestProduct):number{
  return natural(a.brand,b.brand)||natural(a.model,b.model)||
    natural(a.sku,b.sku)||a.sku.localeCompare(b.sku,'es');
}
