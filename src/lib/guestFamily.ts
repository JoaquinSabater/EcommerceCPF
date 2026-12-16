// Pedido rápido 1.6.12 · Armar el diseño completo antes de habilitar la edición.
import type {GuestProduct} from './guestCatalog';
import type {BrowseInfo} from './guestBrowse';

type CatalogPage={
  revision:string; next:string|null; browse?:BrowseInfo;
  products:(GuestProduct & {detail?:number})[];
  details?:Pick<GuestProduct,'commercial'|'images'>[];
};

export function unpack(page:CatalogPage):GuestProduct[]{
  return page.products.map(({detail,...product})=>{
    if(detail===undefined)return product;
    // La posición de una ficha corresponde exclusivamente a su propia tanda.
    const sheet=page.details?.[detail];
    if(!sheet||typeof sheet.commercial!=='string'||!Array.isArray(sheet.images))throw Error('Ficha incompleta');
    return {...product,commercial:sheet.commercial,images:sheet.images};
  });
}

export async function completeFamily<T extends CatalogPage>(first:T,expanded:string,read:(cursor:string)=>Promise<T>){
  const info=first.browse;
  if(!info||!Number.isSafeInteger(info.total)||info.total<0||info.total>10000||
    !Array.isArray(info.designs)||info.designs.some(d=>!Number.isSafeInteger(d.count)||d.count<1)||
    info.designs.reduce((n,d)=>n+d.count,0)!==info.total)throw Error('Índice incompleto');
  const design=info.designs.length===1?info.designs[0]:
    info.total>24?info.designs.find(d=>d.key===expanded):undefined;
  // En búsquedas amplias se ofrece el índice. Nunca recorrer el catálogo entero
  // solo para presentar los nombres de los diseños cerrados.
  if(!design){
    if(info.total<=24&&(first.next!==null||first.products.length!==info.total))throw Error('Lista parcial');
    return {page:first,rows:unpack(first)};
  }
  const rows:GuestProduct[]=[];
  const seen=new Set<string>(),cursors=new Set<string>();
  let page=first;
  for(;;){
    if(page.revision!==first.revision||page.browse?.total!==info.total||
      page.browse.designs.find(d=>d.key===design.key)?.count!==design.count||
      !page.products.length)throw Error('Cambió el diseño');
    for(const p of unpack(page)){
      if(p.designKey!==design.key||seen.has(p.sku)||rows.length>=design.count)throw Error('Variante inconsistente');
      seen.add(p.sku);
      rows.push(p);
    }
    if(page.next===null){
      if(rows.length!==design.count)throw Error('Faltan variantes');
      return {page,rows};
    }
    // El servidor entrega 120 por tanda de diseño. Acotar también ante un
    // puntero circular o una respuesta dañada. No publicar un lote parcial.
    if(!page.next||cursors.has(page.next)||rows.length>=design.count||
      page.products.length!==120)throw Error('Continuación inválida');
    cursors.add(page.next);
    page=await read(page.next);
  }
}
