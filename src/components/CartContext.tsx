"use client";
import { createContext, useContext, useState, useEffect, useRef, ReactNode } from "react";
import {sameVisit, type Visit} from './visitSession';
import { Articulo } from "@/types/types";
import { getMaxAllowedQuantity, getQuantityStep, isDeA10, normalizeQuantity } from "@/lib/quantityRules";

import { importarBorrador, type CartDraft } from "@/lib/cartDraft";

export type CartItem = {
  cartDraftId?: string;
  cartDraftReadOnly?: boolean;
  codigo_interno: string;
  modelo: string;
  item_nombre: string;
  cantidad: number;
  precio_venta: number; 
  sugerencia?: string;
  stock_real: number;
  de_a_10?: number;
  // ✅ NUEVO: Agregar campos de imagen
  foto_portada?: string;
  foto1_url?: string;
  item_id?: number; // Para poder obtener imágenes si no las tenemos
  subcategoria_id?: number;
};

type CartContextType = {
  cart: CartItem[];
  draftScope: string | null;
  cartSaved: boolean;
  visitMatches: (prospectId: number | null) => boolean;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  importCartDraft: (borrador: CartDraft, aceptar: boolean) => ReturnType<typeof importarBorrador>;
  addToCart: (articulo: Articulo, nombre: string, cantidad?: number, sugerencia?: string) => void;
  removeFromCart: (codigo_interno: string) => void;
  changeQuantity: (codigo_interno: string, delta: number) => void;
  setItemQuantity: (codigo_interno: string, cantidad: number, articulo?: Articulo) => void;
  updateSugerencia: (codigo_interno: string, sugerencia: string) => void;
  clearCart: () => void;
  discardLinkedDraft: (expected: readonly CartItem[], encoded: string, account: string) => boolean;
  getStockWarnings: () => { hasWarnings: boolean; warnings: string[] };
};

const CartContext = createContext<CartContextType | undefined>(undefined);

const CART_STORAGE_KEY = 'ecommerce_cart';

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}

// ✅ NUEVO: Función helper para obtener imagen principal
const getCloudinaryImageUrl = (dataDetail: any): string => {
  if (dataDetail.foto_portada && dataDetail.foto_portada.trim() !== '') {
    return dataDetail.foto_portada;
  } else if (dataDetail.foto1_url && dataDetail.foto1_url.trim() !== '') {
    return dataDetail.foto1_url;
  } else if (dataDetail.foto2_url && dataDetail.foto2_url.trim() !== '') {
    return dataDetail.foto2_url;
  } else if (dataDetail.foto3_url && dataDetail.foto3_url.trim() !== '') {
    return dataDetail.foto3_url;
  } else if (dataDetail.foto4_url && dataDetail.foto4_url.trim() !== '') {
    return dataDetail.foto4_url;
  }
  return '';
};

// Las visitas no heredan el almacenamiento local del cliente ni un borrador de WhatsApp.
export function CartProvider({children, scope = null, visit = null}: {
  children: ReactNode; scope?: string | null; visit?: Visit | null;
}) {
  const storageKey = visit?.cartKey ?? (scope ? CART_STORAGE_KEY + ':wa:' + scope : CART_STORAGE_KEY);
  return <StoredCart key={storageKey} storageKey={storageKey} scope={visit ? null : scope} visit={visit}>{children}</StoredCart>;
}

function StoredCart({children, storageKey, scope, visit}: {
  children: ReactNode; storageKey: string; scope: string | null; visit: Visit | null;
}) {
  const storage = () => visit ? window.sessionStorage : window.localStorage;
  const visitMatches = (prospectId: number | null) => {
    if (!sameVisit(visit, window.localStorage)) return false;
    if (!visit) return prospectId === null;
    return !visit.isChatbot && visit.prospecto.id === prospectId;
  };
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  const [cartReadOK, setCartReadOK] = useState(false);
  const [saved, setSaved] = useState<CartItem[] | null>(null);
  const lastRead = useRef<string | null>(null);

  // Recuperar solo la selección correspondiente al modo actual.
  useEffect(() => {
    try {
      const savedCart = storage().getItem(storageKey);
      lastRead.current = savedCart;
      if (savedCart !== null) {
        const parsedCart: unknown = JSON.parse(savedCart);
        if (!Array.isArray(parsedCart)) throw new Error('Carrito local no reconocido');
        setCart(parsedCart);
        setSaved(parsedCart);
      }
      setCartReadOK(true);
    } catch (error) {
      console.error('Error cargando carrito desde localStorage:', error);
    } finally {
      setIsLoaded(true);
    }
    if (!scope) return;
    const invalidate = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setCartReadOK(false);
    };
    window.addEventListener('storage', invalidate);
    return () => window.removeEventListener('storage', invalidate);
  }, [scope, storageKey, visit]);

  // Conservar los cambios de esta selección.
  useEffect(() => {
    if (isLoaded && cartReadOK && cart !== saved) {
      try {
        if ((visit && !sameVisit(visit, window.localStorage)) ||
            ((scope || visit) && lastRead.current !== storage().getItem(storageKey))) {
          setCartReadOK(false);
          return;
        }
        const encoded = JSON.stringify(cart);
        if (encoded !== lastRead.current && (cart.length > 0 || lastRead.current !== null)) {
          storage().setItem(storageKey, encoded);
          lastRead.current = encoded;
        }
        setSaved(cart);
      } catch (error) {
        if (scope || visit) setCartReadOK(false);
        console.error('Error guardando carrito en localStorage:', error);
      }
    }
  }, [cart, isLoaded, cartReadOK, saved, scope, storageKey, visit]);

  const importCartDraft = (borrador: CartDraft, aceptar: boolean) =>
    importarBorrador(borrador, aceptar, {
      cargado: !visit && isLoaded && cartReadOK,
      actual: cart,
      leer: () => localStorage.getItem(storageKey),
      actualizar: setCart,
    });

  // ✅ Función para obtener advertencias de stock
  const getStockWarnings = () => {
    const warnings: string[] = [];
    
    cart.forEach(item => {
      if (item.cantidad > item.stock_real) {
        warnings.push(`${item.modelo}: solicitado ${item.cantidad}, disponible ${item.stock_real}`);
      }
      if (isDeA10(item) && item.cantidad % 10 !== 0) {
        warnings.push(`${item.modelo}: la cantidad debe ser multiplo de 10`);
      }
    });
    
    return {
      hasWarnings: warnings.length > 0,
      warnings
    };
  };

  const addToCart = async (articulo: Articulo, nombre: string, cantidad: number = 1, sugerencia: string = '') => {
    setCart((prev) => {
      const found = prev.find((i) => i.codigo_interno === articulo.codigo_interno);
      const stockDisponibleInicial = Number(articulo.stock_real || found?.stock_real || 0);
      const quantityRuleItem = { de_a_10: articulo.de_a_10 ?? found?.de_a_10 ?? 0 };
      const cantidadNormalizada = normalizeQuantity(cantidad, quantityRuleItem, stockDisponibleInicial);

      if (cantidadNormalizada <= 0) {
        return prev;
      }

      if (found) {
        // ✅ SILENCIOSO: No exceder stock disponible (sin alert)
        const stockDisponible = Number(articulo.stock_real || found.stock_real || 0);
        const nuevaCantidad = normalizeQuantity(found.cantidad + cantidadNormalizada, quantityRuleItem, stockDisponible);
        
        if (nuevaCantidad > stockDisponible) {
          // ✅ SILENCIOSO: Solo agregar hasta el máximo disponible
          const stockMaximoPermitido = getMaxAllowedQuantity(stockDisponible, quantityRuleItem);
          const cantidadMaximaAAgregar = Math.max(0, stockMaximoPermitido - found.cantidad);
          if (cantidadMaximaAAgregar <= 0) {
            return prev; // No se puede agregar nada
          }
          
          const updatedCart = prev.map((i) =>
            i.codigo_interno === articulo.codigo_interno
              ? { 
                  ...i, 
                  cantidad: stockMaximoPermitido, // ✅ Establecer al máximo disponible
                  precio_venta: articulo.precio_venta || i.precio_venta,
                  sugerencia: sugerencia || i.sugerencia,
                  stock_real: Number(articulo.stock_real || i.stock_real || 0),
                  de_a_10: Number(articulo.de_a_10 ?? i.de_a_10 ?? 0)
                }
              : i
          );
          return updatedCart;
        }
        
        const updatedCart = prev.map((i) =>
          i.codigo_interno === articulo.codigo_interno
            ? { 
                ...i, 
                cantidad: nuevaCantidad,
                precio_venta: articulo.precio_venta || i.precio_venta,
                sugerencia: sugerencia || i.sugerencia,
                stock_real: Number(articulo.stock_real || i.stock_real || 0),
                de_a_10: Number(articulo.de_a_10 ?? i.de_a_10 ?? 0)
              }
            : i
        );
        return updatedCart;
      }
      
      // ✅ SILENCIOSO: Stock para nuevo item (sin alert)
      const stockDisponible = Number(articulo.stock_real || 0);
      let cantidadFinal = cantidadNormalizada;
      const stockMaximoPermitido = getMaxAllowedQuantity(stockDisponible, quantityRuleItem);
      if (cantidadFinal > stockMaximoPermitido) {
        if (stockDisponible <= 0) {
          return prev; // No agregar nada si no hay stock
        }
        // ✅ Agregar solo la cantidad disponible
        cantidadFinal = stockMaximoPermitido;
      }
      
      // ✅ NUEVO: Obtener imagen del producto de forma asíncrona
      const nuevoItem: CartItem = {
        codigo_interno: articulo.codigo_interno,
        modelo: articulo.modelo,
        item_nombre: articulo.item_nombre || nombre || 'Sin nombre',
        cantidad: cantidadFinal,
        precio_venta: Number(articulo.precio_venta) || 0,
        sugerencia: sugerencia,
        stock_real: Number(articulo.stock_real || 0),
        de_a_10: Number(quantityRuleItem.de_a_10 || 0),
        item_id: articulo.item_id,
        subcategoria_id: (articulo as any).subcategoria_id,
        foto_portada: '',
        foto1_url: ''
      };

      // ✅ Obtener imagen de forma asíncrona después de agregar el item
      if (articulo.item_id) {
        fetch(`/api/detalle?id=${articulo.item_id}`)
          .then(res => res.json())
          .then(dataDetail => {
            const imagenPrincipal = getCloudinaryImageUrl(dataDetail);
            if (imagenPrincipal) {
              setCart(currentCart => 
                currentCart.map(item => 
                  item.codigo_interno === articulo.codigo_interno 
                    ? { 
                        ...item, 
                        foto_portada: dataDetail.foto_portada || '',
                        foto1_url: dataDetail.foto1_url || '',
                        subcategoria_id: dataDetail.subcategoria_id || dataDetail?.detalle?.subcategoria_id || item.subcategoria_id
                      }
                    : item
                )
              );
            }
          })
          .catch(error => {
            console.warn(`No se pudo obtener imagen para ${articulo.modelo}:`, error);
          });
      }
      
      return [...prev, nuevoItem];
    });
  };

  const removeFromCart = (codigo_interno: string) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.codigo_interno === codigo_interno
            ? { ...i, cantidad: i.cantidad - getQuantityStep(i) }
            : i
        )
        .filter((i) => i.cantidad > 0)
    );
  };

  const changeQuantity = (codigo_interno: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.codigo_interno === codigo_interno) {
            const stockDisponible = Number(i.stock_real || 0);
            const nuevaCantidad = normalizeQuantity(i.cantidad + delta, i, stockDisponible);
            
            // ✅ SILENCIOSO: No exceder stock disponible al incrementar (sin alert)
            if (delta > 0) {
              if (nuevaCantidad > stockDisponible) {
                return { ...i, cantidad: getMaxAllowedQuantity(stockDisponible, i) }; // ✅ Establecer al máximo silenciosamente
              }
            }
            
            return { ...i, cantidad: nuevaCantidad };
          }
          return i;
        })
        .filter((i) => i.cantidad > 0)
    );
  };

  const setItemQuantity = (codigo_interno: string, cantidad: number, articulo?: Articulo) => {
    setCart((prev) => {
      const found = prev.find((i) => i.codigo_interno === codigo_interno);
      if (found) {
        if (cantidad === 0) {
          return prev.filter((i) => i.codigo_interno !== codigo_interno);
        } else {
          // ✅ SILENCIOSO: No exceder stock disponible (sin alert)
          const stockDisponible = Number(articulo?.stock_real || found.stock_real || 0);
          const cantidadFinal = normalizeQuantity(cantidad, articulo ?? found, stockDisponible);
          
          return prev.map((i) =>
            i.codigo_interno === codigo_interno
              ? { 
                  ...i, 
                  cantidad: Math.max(cantidadFinal, 0),
                  stock_real: Number(articulo?.stock_real || i.stock_real || 0),
                  de_a_10: Number(articulo?.de_a_10 ?? i.de_a_10 ?? 0)
                }
              : i
          );
        }
      } else if (cantidad > 0 && articulo) {
        // ✅ SILENCIOSO: Stock para nuevo item (sin alert)
        const stockDisponible = Number(articulo.stock_real || 0);
        const cantidadFinal = normalizeQuantity(cantidad, articulo, stockDisponible);
        
        if (cantidadFinal <= 0) {
          return prev; // No agregar si no hay stock
        }
        
        const nuevoItem: CartItem = {
          codigo_interno: articulo.codigo_interno,
          modelo: articulo.modelo,
          item_nombre: articulo.item_nombre || 'Sin nombre',
          cantidad: cantidadFinal,
          precio_venta: articulo.precio_venta,
          sugerencia: '',
          stock_real: Number(articulo.stock_real || 0),
          de_a_10: Number(articulo.de_a_10 || 0),
          item_id: articulo.item_id,
          subcategoria_id: (articulo as any).subcategoria_id,
          foto_portada: '',
          foto1_url: ''
        };

        // ✅ Obtener imagen de forma asíncrona
        if (articulo.item_id) {
          fetch(`/api/detalle?id=${articulo.item_id}`)
            .then(res => res.json())
            .then(dataDetail => {
              const imagenPrincipal = getCloudinaryImageUrl(dataDetail);
              if (imagenPrincipal) {
                setCart(currentCart => 
                  currentCart.map(item => 
                    item.codigo_interno === articulo.codigo_interno 
                      ? { 
                          ...item, 
                          foto_portada: dataDetail.foto_portada || '',
                          foto1_url: dataDetail.foto1_url || '',
                          subcategoria_id: dataDetail.subcategoria_id || dataDetail?.detalle?.subcategoria_id || item.subcategoria_id
                        }
                      : item
                  )
                );
              }
            })
            .catch(error => {
              console.warn(`No se pudo obtener imagen para ${articulo.modelo}:`, error);
            });
        }

        return [...prev, nuevoItem];
      }
      return prev;
    });
  };

  const updateSugerencia = (codigo_interno: string, sugerencia: string) => {
    setCart((prev) =>
      prev.map((i) =>
        i.codigo_interno === codigo_interno
          ? { ...i, sugerencia }
          : i
      )
    );
  };

  // El segundo clic debe seguir apuntando al mismo carrito vinculado y guardado.
  // Una edición pendiente de React o una escritura en otra pestaña tienen prioridad.
  const discardLinkedDraft = (expected: readonly CartItem[], encoded: string, account: string) => {
    if (!scope || scope !== account || !cartReadOK || cart !== saved || cart !== expected ||
        !cart.length || !cart[0].cartDraftId || cart.some(x => x.cartDraftId !== cart[0].cartDraftId) ||
        lastRead.current !== encoded || JSON.stringify(cart) !== encoded) return false;
    try {
      if (localStorage.getItem(storageKey) !== encoded) return false;
    } catch { return false; }
    setCart(previous => previous === expected ? [] : previous);
    return true;
  };

  const clearCart = () => {
    setCart([]);
    try {
      if (!scope && !visit) localStorage.removeItem(storageKey);
    } catch (error) {
      console.error('Error limpiando carrito del localStorage:', error);
    }
  };

  if (!isLoaded) {
    return null;
  }

  if ((scope || visit) && !cartReadOK) {
    return <p role="alert">No pudimos sincronizar el carrito. Revisá la otra pestaña y recargá esta página.</p>;
  }

  return (
    <CartContext.Provider value={{ 
      cart, 
      draftScope: scope,
      visitMatches,
      cartSaved: cartReadOK && saved === cart,
      cartOpen,
      setCartOpen,
      importCartDraft,
      addToCart, 
      removeFromCart, 
      changeQuantity, 
      setItemQuantity, 
      updateSugerencia,
      clearCart,
      discardLinkedDraft,
      getStockWarnings
    }}>
      {children}
    </CartContext.Provider>
  );
}
