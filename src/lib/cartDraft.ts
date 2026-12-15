// Propuesta 1.1 · 13/12/2026 · Dirección. Importación íntegra a un solo CartProvider.
import type { CartItem } from '@/components/CartContext';

type Ficha = Pick<CartItem, 'codigo_interno' | 'modelo' | 'item_nombre' | 'precio_venta' |
  'stock_real' | 'foto_portada' | 'foto1_url'> & {
  de_a_10: 0 | 1;
  item_id: number;
  subcategoria_id: number;
};

export type CartDraft = {
  cartDraftId?: string;
  cartDraftReadOnly?: boolean;
  expiresAtMs: number;
  items: readonly { sku: string; cantidad: number }[];
  articulos: readonly Ficha[];
};

type Destino = {
  cargado: boolean;
  actual: readonly CartItem[];
  leer: () => string | null;
  actualizar: (cambio: (prev: CartItem[]) => CartItem[]) => void;
};

const positivo = (n: number) => Number.isSafeInteger(n) && n > 0;
const texto = (s: string) => typeof s === 'string' && s.trim().length > 0;

// Una coincidencia de códigos sin cantidades ni precio no identifica el mismo pedido.
export function mismaSeleccion(actual: readonly CartItem[], esperado: readonly CartItem[]) {
  if (!actual.length || actual.length !== esperado.length) return false;
  const disponibles = new Map(esperado.map(f => [f.codigo_interno, f]));
  if (disponibles.size !== esperado.length) return false;
  for (const f of actual) {
    if (!f) return false;
    const esperado = disponibles.get(f.codigo_interno);
    if (!esperado || esperado.cantidad !== f.cantidad || esperado.precio_venta !== f.precio_venta ||
        esperado.item_id !== f.item_id || esperado.cartDraftId !== f.cartDraftId ||
        esperado.cartDraftReadOnly !== f.cartDraftReadOnly) return false;
    disponibles.delete(f.codigo_interno);
  }
  return true;
}

export function prepararLineas(b: CartDraft) {
  if (!b || !positivo(b.expiresAtMs) || b.expiresAtMs <= Date.now()) return 'vencido';
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 20 ||
      !Array.isArray(b.articulos) || b.items.length !== b.articulos.length) return 'incompleto';

  if (b.cartDraftId !== undefined && (typeof b.cartDraftId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(b.cartDraftId))) return 'incompleto';
  const pendientes = new Map<string, Ficha>();
  for (const f of b.articulos) {
    if (!f || !texto(f.codigo_interno) || pendientes.has(f.codigo_interno)) return 'ficha_invalida';
    pendientes.set(f.codigo_interno, f);
  }
  const lineas: CartItem[] = [];
  for (const item of b.items) {
    if (!item || typeof item.sku !== 'string' || !/^[A-Z0-9]{7,30}$/.test(item.sku)) return 'sku_invalido';
    const f = pendientes.get(item.sku);
    if (!f) return 'sku_invalido';
    pendientes.delete(item.sku);
    const { cantidad } = item;
    const { codigo_interno, item_id, subcategoria_id, modelo, item_nombre,
      precio_venta, stock_real, de_a_10, foto_portada, foto1_url } = f;
    if (!positivo(cantidad) || cantidad > 9999) return 'presentacion';
    if (!positivo(item_id) || !positivo(subcategoria_id) || !texto(item_nombre) || !texto(modelo) ||
        !Number.isFinite(precio_venta) || precio_venta <= 0 ||
        !Number.isSafeInteger(Math.round(precio_venta * 100) * cantidad) ||
        Math.round(precio_venta * 100) / 100 !== precio_venta ||
        (foto_portada !== undefined && typeof foto_portada !== 'string') ||
        (foto1_url !== undefined && typeof foto1_url !== 'string')) return 'ficha_invalida';
    if ((de_a_10 !== 0 && de_a_10 !== 1) ||
        cantidad % (de_a_10 ? 10 : 1) !== 0) return 'presentacion';
    if (!positivo(stock_real) || cantidad > stock_real) return 'sin_stock';
    lineas.push({ ...(b.cartDraftId ? {cartDraftId:b.cartDraftId,cartDraftReadOnly:b.cartDraftReadOnly !== false} : {}), codigo_interno, item_id, subcategoria_id, modelo, item_nombre, cantidad,
      precio_venta, stock_real, de_a_10, foto_portada, foto1_url, sugerencia: '' });
  }

  return lineas;
}

// Sólo desde un clic explícito y con el borrador completo revalidado por la tienda.
export function importarBorrador(b: CartDraft, aceptar: boolean, destino: Destino) {
  if (aceptar !== true) return 'sin_confirmacion';
  if (!destino.cargado) return 'sin_cargar';
  const lineas = prepararLineas(b);
  if (!Array.isArray(lineas)) return lineas;
  if (!Array.isArray(destino.actual)) return 'almacen_invalido';
  try {
    const raw = destino.leer();
    const datos = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(datos)) return 'almacen_invalido';
    if (destino.actual.length || datos.length) {
      return mismaSeleccion(destino.actual, lineas) && mismaSeleccion(datos, lineas)
        ? 'ya_cargado' : 'ocupado';
    }
  } catch {
    return 'almacen_invalido';
  }
  // Una edición concurrente tiene prioridad sobre la importación.
  destino.actualizar(prev => Array.isArray(prev) && prev.length === 0 ? lineas : prev);
  return 'encolado';
}
