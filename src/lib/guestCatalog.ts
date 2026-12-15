import {createHash} from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export type GuestProduct = {
  sku: string;
  title: string;
  brand: string;
  model: string;
  description: string;
  /** Solo nombre de subcategoría. Las secciones de portada no definen el rubro. */
  category: string;
  step: 1 | 10;
  image: string | null;
  // Solo en la vista de detalle del piloto. La identidad del pedido no usa este texto.
  commercial?: string;
  images?: string[];
  cents?: number;
  /** Identidad opaca del ítem dentro de la subcategoría, solo en pedido rápido. */
  designKey?: string;
};

const PAGE_SIZE = 100;
const SKU = /^[A-Z0-9]{7,30}$/;
const CLOUD = 'https://res.cloudinary.com/dpltz52z9/image/upload/f_jpg,q_auto,c_limit,w_480/';

export function isGuestSku(value: unknown): value is string {
  return typeof value === 'string' && SKU.test(value);
}

// Solo imágenes del propio artículo. Nunca se acepta una URL del origen como destino.
function productImage(row: RowDataPacket): string | null {
  for (const value of [row.cover, row.photo]) {
    if (typeof value !== 'string' || value.length > 150) continue;
    const id = value.trim();
    const match = /^productos\/([1-9]\d{0,9})\/(?:portada|galeria)\/([a-zA-Z0-9_-]{4,100})$/.exec(id);
    if (!match || match[1] !== String(row.item_id)) continue;
    if (/promo|oferta|precio|price|usd|liquidacion|rebaja|club|sub[_-]?dolar|menos[_-]?de[_-]?1|gratis|bonifica|descuento|(?:^|[_-])off(?:[_-]|$)/i.test(match[2])) continue;
    return CLOUD + id + '.jpg';
  }
  return null;
}

function label(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 255 || /[<>]|https?:\/\//i.test(value)) return null;
  return value.replace(/\s+/g, ' ').trim();
}

// Misma identidad comercial en la búsqueda, el carrito y la conformidad firmada.
// La marca Genérico debe venir del ERP. Nunca deducirla por el modelo.
export function guestIdentity(item: unknown, marca: unknown, modelo: unknown, subcategoria: unknown) {
  const title = label(item), brand = label(marca), model = label(modelo);
  if (!title || !brand || !model || !label(subcategoria)) return null;
  return {title, brand, model, description: [title, brand, model].join(' ')};
}

export function project(row: RowDataPacket, showPrices: boolean): GuestProduct | null {
  const identity = guestIdentity(row.title, row.brand, row.model, row.category);
  const category = label(row.category);
  const step = Number(row.step);
  if (!identity || !category || (step !== 1 && step !== 10)) return null;
  const product: GuestProduct = {
    sku: row.sku, ...identity, category, step, image: productImage(row),
  };
  if (showPrices === true) {
    const cents = Number(row.unit_cents);
    if (!Number.isSafeInteger(cents) || cents < 1) return null;
    product.cents = cents;
  }
  return product;
}

// Filtros y campos compartidos con la búsqueda paginada. La disponibilidad se valida aparte.
export const guestRows = `SELECT a.codigo_interno AS sku, i.nombre AS title, m.nombre AS brand,
            a.modelo AS model, s.nombre AS category, CASE WHEN i.de_a_10 = 1 THEN 10 ELSE 1 END AS step,
            i.id AS item_id, pic.foto_portada AS cover, pic.foto1_url AS photo,
            ROUND(a.precio_venta * 100) AS unit_cents
       FROM articulos a
       JOIN items i ON i.id = a.item_id
       JOIN subcategorias s ON s.id = i.subcategoria_id
       JOIN categorias_principales cp ON cp.id = s.categoria_principal_id AND cp.id = 1
       JOIN marcas m ON m.id = a.marca_id
       LEFT JOIN item_detalle pic ON pic.item_id = i.id
      WHERE a.codigo_interno > ?
        AND i.id > 0 AND m.id > 0 AND s.id > 0
        AND REGEXP_LIKE(a.codigo_interno, '^[A-Z0-9]{7,30}$', 'c')
        AND i.disponible = 1 AND a.ubicacion <> 'SIN STOCK'
        AND a.es_pesificado = 0 AND a.precio_venta > 0
        AND a.precio_venta = ROUND(a.precio_venta, 2)
        AND COALESCE(i.de_a_10, 0) IN (0, 1)
        AND COALESCE(pic.contenido_especial, 0) = 0
        AND (SELECT COUNT(*) FROM item_detalle d WHERE d.item_id = i.id) <= 1`;

// La disponibilidad es orientativa. El checkout autenticado debe volver a validar
// el pedido completo, las cantidades y los precios que correspondan a la cuenta.
export async function getGuestCatalog(
  db: Pick<Pool, 'execute'>, after: string | undefined, showPrices: boolean,
): Promise<{ products: GuestProduct[]; next: string | null }> {
  if (after !== undefined && !isGuestSku(after)) throw new TypeError('Cursor inválido');
  const list=await activeList(db);
  const [rows] = await db.execute<RowDataPacket[]>(
    `${guestRows}
        AND (calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno))
            >= CASE WHEN i.de_a_10 = 1 THEN 10 ELSE 1 END
      ORDER BY a.codigo_interno ASC LIMIT ${PAGE_SIZE + 1}`,
    [after ?? ''],
  );
  const products: GuestProduct[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isGuestSku(row.sku) || row.sku === after || seen.has(row.sku)) {
      throw new Error('Catálogo inconsistente');
    }
    seen.add(row.sku);
    if (seen.size > PAGE_SIZE) break;
    const product = project(row, showPrices);
    const ref=list.prices.get(row.sku);
    if (product && ref && ref.step===product.step && ref.cents===Number(row.unit_cents)) products.push(product);
  }
  // El cursor avanza incluso si una ficha incompleta se omitió al proyectarla.
  if(Date.now()>=list.until) throw Error('Lista vencida');
  return { products, next: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].sku : null };
}

// Lectura de la publicación que ya cotejó el ARM. El adaptador de destino
// debe exponer una única fila de la sincronización, sin datos de clientes.
export async function requireGuestLab(db:Pick<Pool,'execute'>) {
  const [rows]=await db.execute<RowDataPacket[]>('SELECT DATABASE() AS base, @@global.skip_networking AS sin_red');
  const server=rows[0];
  if (rows.length!==1 || Number(server.sin_red)!==1 ||
      !/^(cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(server.base)) {
    throw Error('El carrito de ensayo requiere una base aislada');
  }
}

// Solo la búsqueda puede reutilizar la tabla ya validada. La huella se recalcula
// sobre los bytes actuales en cada lectura y los cortes temporales se verifican
// siempre. El cierre y la revisión de diferencias leen una tabla independiente.
type PriceMap=ReadonlyMap<string,{cents:number;step:number}>;
const lastPrices=new WeakMap<Pick<Pool,'execute'>,{tag:string;prices:PriceMap}>();

function validatedPrices(raw:string):PriceMap {
  const data:unknown=JSON.parse(raw);
  if(!Array.isArray(data)||!data.length||data.length>10000)throw Error('Lista incompleta');
  const prices=new Map<string,{cents:number;step:number}>();
  for(const item of data) {
    if(!item || !isGuestSku(item.sku)||prices.has(item.sku)|| ![1,10].includes(item.minimo) ||
       !Number.isSafeInteger(item.centavos)||item.centavos<1||item.centavos>2147483647) throw Error('Lista inconsistente');
    prices.set(item.sku,Object.freeze({cents:item.centavos,step:item.minimo}));
  }
  return prices;
}

export async function activeList(db:Pick<Pool,'execute'>, lock=false, reuse=false) {
  await requireGuestLab(db);
  const [rows]=await db.execute<RowDataPacket[]>(
    'SELECT archivo, estado, version, comprobada, cantidad, shaFilas, filasJson, vence, venceEn FROM carrito_invitado_lista_arm LIMIT 2'+(lock?' FOR SHARE':''));
  const row=rows[0],now=Date.now();
  const validAt=Number(row?.comprobada);
  const approvedFile = process.env.GUEST_LIST_FILE_ID;
  if(!approvedFile?.trim() || rows.length!==1 || row.archivo!==approvedFile || row.estado!=='activa' ||
    typeof row.version!=='string' || !/^[1-9]\d{1,8}\.0$/.test(row.version) ||
    !Number.isSafeInteger(validAt)||validAt>now||now-validAt>=7200000 ||
    typeof row.filasJson!=='string'||row.filasJson.length>4194304||
    createHash('sha256').update(row.filasJson).digest('hex')!==row.shaFilas) throw Error('Lista no verificada');
  const tag=row.archivo+'-'+row.version+'-'+row.shaFilas;
  const cached=reuse&&!lock?lastPrices.get(db):undefined;
  const prices=cached?.tag===tag?cached.prices:validatedPrices(row.filasJson);
  if(prices.size!==Number(row.cantidad))throw Error('Lista incompleta');
  let until=validAt+7200000;
  for (const raw of [row.vence,row.venceEn]) {
    if (raw===null) continue;
    const cutoff=Number(raw);
    if (!Number.isSafeInteger(cutoff) || cutoff<=now) throw Error('Lista vencida');
    until=Math.min(until,cutoff);
  }
  if(reuse&&!lock&&cached?.tag!==tag)lastPrices.set(db,{tag,prices});
  // No entregar una referencia modificable al mapa reutilizado.
  return {prices:reuse&&!lock?Object.freeze({get:prices.get.bind(prices)}):prices,tag,until};
}
