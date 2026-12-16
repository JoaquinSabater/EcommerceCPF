"use client";

import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { currentVisit, sameVisit, type Visit } from './visitSession';
import { CartProvider } from '@/components/CartContext';
import { forgetReference, legacyCart, localClient, reviewPath, verifiedClient, pilotAccount } from './cartReference';

type Pilot = 'checking' | 'ordinary' | 'blocked' | {scope: string; legacy: boolean};
const PilotContext = createContext<Pilot>('ordinary');

export function useCartPilot() {
  return useContext(PilotContext);
}

export default function CartPilotProvider({children}: {children: ReactNode}) {
  const path = usePathname();
  // El mismo proveedor permanece montado al navegar por la tienda.
  // La gestión de fotos tiene su propia sesión de personal. No inicia el carrito.
  if (path === '/fotos') return <>{children}</>;
  if (path === '/prospecto-order' ||
      (process.env.NEXT_PUBLIC_GUEST_CART === '1' && (path === '/invitado' || path === '/invitado/seleccion'))) return <>{children}</>;
  if (path !== '/public' && !path.startsWith('/public/')) {
    return <CartProvider>{children}</CartProvider>;
  }
  return <Storefront>{children}</Storefront>;
}

function Storefront({children}: {children: ReactNode}) {
  const path = usePathname();
  const [visit, setVisit] = useState<Visit | null>(null);
  const [pilot, setPilot] = useState<Pilot>('checking');
  useEffect(() => {
    if (pilot === 'ordinary' && path === reviewPath) {
      // Un siguiente ingreso normal debe ir al catálogo.
      try { forgetReference(window.sessionStorage); } catch { /* almacenamiento inaccesible */ }
    }
  }, [path, pilot]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let initial: string | null;
    try { initial = localClient(window.localStorage); }
    catch { setPilot('blocked'); return; }

    const visitAtEntry = currentVisit(window.localStorage);
    if (visitAtEntry === 'blocked') { setPilot('blocked'); return; }
    setVisit(visitAtEntry);

    async function verify() {
      if (visitAtEntry || process.env.NEXT_PUBLIC_CART_PILOT !== '1') {
        setPilot('ordinary');
        return;
      }
      try {
        const scope = await verifiedClient(signal);
        if (signal.aborted) return;
        if (!scope) return setPilot('ordinary');
        // Aunque el navegador tenga otro carrito, usar siempre la clave del titular.
        setPilot(pilotAccount(window.localStorage, scope) ?? 'blocked');
      } catch {
        if (!signal.aborted) setPilot('ordinary');
      }
    }

    const invalidate = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key === null || initial !== localClient(window.localStorage) ||
          !sameVisit(visitAtEntry, window.localStorage)) {
        controller.abort();
        try { forgetReference(window.sessionStorage); } catch { /* almacenamiento inaccesible */ }
        setPilot('blocked');
      } else if (event.key === 'ecommerce_cart' && initial) {
        const legacy = legacyCart(window.localStorage) !== 'empty';
        setPilot(current => typeof current === 'object' ? {...current, legacy} : current);
      }
    };
    const onResume = (event: PageTransitionEvent) => {
      if (event.persisted && (initial || visitAtEntry)) window.location.reload();
    };
    window.addEventListener('storage', invalidate);
    window.addEventListener('pageshow', onResume);
    queueMicrotask(() => { if (!signal.aborted) void verify(); });
    return () => {
      controller.abort();
      window.removeEventListener('storage', invalidate);
      window.removeEventListener('pageshow', onResume);
    };
  }, []);

  if (pilot === 'checking') return <p role="status" className="p-6 text-center">Cargando la tienda…</p>;
  // En la revisión no mostrar el carrito genérico ante una sesión sin verificar.
  if (pilot === 'ordinary' && path === reviewPath) return (
    <section className="mx-auto max-w-xl p-8 text-center">
      <p role="alert">Esta propuesta no está disponible. Abrí el enlace con la cuenta destinataria.</p>
      <a href="/" className="mt-4 block font-semibold underline">Iniciar sesión</a>
      <a href="/public" className="mt-4 block font-semibold underline">Ir al catálogo</a>
    </section>
  );
  if (pilot === 'blocked') return (
    <section className="mx-auto max-w-xl p-8 text-center">
      <p role="alert">No pudimos comprobar la cuenta o el carrito anterior. Revisá tu sesión y volvé a cargar la tienda.</p>
      <button type="button" className="mt-4 rounded-lg bg-orange-700 px-5 py-3 text-white"
        onClick={() => window.location.reload()}>Recargar tienda</button>
    </section>
  );

  return (
    <PilotContext.Provider value={pilot}>
      <CartProvider visit={visit} scope={typeof pilot === 'object' ? pilot.scope : null}>
        {children}
      </CartProvider>
    </PilotContext.Provider>
  );
}
