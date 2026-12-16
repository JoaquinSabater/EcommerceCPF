'use client';

import { useAuth } from '@/hooks/useAuth';
import { useProspectoMode } from '@/hooks/useProspectoMode';
import ProspectAccess from './ProspectAccess';
import { currentVisit } from './visitSession';
import { destinationAfterLogin, reviewPath } from './cartReference';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

interface RouteGuardProps {
  children: React.ReactNode;
}

export default function RouteGuard({ children }: RouteGuardProps) {
  const path = usePathname();
  const token = useSearchParams().get('token');
  const guest = process.env.NEXT_PUBLIC_GUEST_CART === '1';
  // Un solo responsable por acceso. Los enlaces de contraseña y stock tienen su propio circuito.
  // La gestión de fotos tiene su propia sesión de personal. No inicia el carrito.
  if (path === '/fotos') return <>{children}</>;
  if (path === '/prospecto-order') return <>{children}</>;
  if (token !== null && (path === '/' || path === '/public' || path.startsWith('/public/') ||
      (guest && path === '/invitado'))) {
    return <ProspectAccess key={token} token={token} />;
  }
  if (guest && path === '/invitado/seleccion') return <>{children}</>;
  if (guest && path === '/invitado/activar' && process.env.NEXT_PUBLIC_GUEST_NOTICES_V163 === '1') return <>{children}</>;
  if (guest && path === '/invitado') return <GuestEntry>{children}</GuestEntry>;
  return <CheckedRoute>{children}</CheckedRoute>;
}

// El servidor no recibe el fragmento de una propuesta de WhatsApp.
function openLinkedOrder() {
  if (process.env.NEXT_PUBLIC_CART_PILOT !== '1' || !window.location.hash.startsWith('#pedido=')) return false;
  window.location.replace('/' + window.location.hash);
  return true;
}

function GuestEntry({ children }: RouteGuardProps) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!openLinkedOrder()) setReady(true);
  }, []);
  if (!ready) return <p role="status" className="p-6 text-center">Abriendo la tienda…</p>;
  return <>{children}</>;
}

function CheckedRoute({children}: RouteGuardProps) {
  const { user, loading } = useAuth();
  const { isProspectoMode, isChatbotMode, prospectoData, needsNewLink } = useProspectoMode();
  const pathname = usePathname();
  const router = useRouter();
  
  const publicRoutes = useMemo(() => [
    '/',
    '/auth/forgot-password',
    '/auth/set-password', 
    '/auth/reset-password',
    '/prospecto-order',
    '/stock-ambulante'
  ], []);
  
  const isPublicRoute = useMemo(() => 
    publicRoutes.includes(pathname), 
    [publicRoutes, pathname]
  );
  
  // ✅ MODIFICADO: Incluir isChatbotMode en acceso válido
  const hasValidAccess = useMemo(() => 
    user || (isProspectoMode && prospectoData) || (isChatbotMode && prospectoData), 
    [user, isProspectoMode, isChatbotMode, prospectoData]
  );
  
  const refreshVisit = !user && needsNewLink && (pathname === '/public' || pathname.startsWith('/public/'));

  useEffect(() => {
    const guestEntry = process.env.NEXT_PUBLIC_GUEST_CART === '1' &&
      (pathname === '/public' || pathname === '/public/carrito');
    if (guestEntry && openLinkedOrder()) return;
    if (loading || isPublicRoute || refreshVisit) {
      return;
    }
    
    if (!hasValidAccess) {
      if (guestEntry) {
        try {
          const store = window.localStorage;
          const existing = store.getItem('user') || currentVisit(store) !== null ||
            /(?:^|;\s*)(?:auth_user|auth_token|prospecto_token)=/.test(document.cookie);
          const proposal = process.env.NEXT_PUBLIC_CART_PILOT === '1' &&
            destinationAfterLogin(window.sessionStorage) === reviewPath;
          if (!existing && !proposal) {
            window.location.replace('/invitado');
            return;
          }
        } catch { /* Ante una duda, usar los controles normales de la tienda. */ }
      }
      console.log('❌ Sin acceso válido, redirigiendo al login');
      router.push('/');
    }
  }, [loading, isPublicRoute, hasValidAccess, router, refreshVisit, pathname]);
  
  
  if (isPublicRoute) {
    return <>{children}</>;
  }
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-600 mb-4"></div>
          <p className="text-gray-600">
            Verificando acceso…
          </p>
        </div>
      </div>
    );
  }
  
  if (refreshVisit) {
    return <section className="mx-auto max-w-lg p-8 text-center">
      <p role="alert">Para retomar la visita, volvé a abrir el enlace que recibiste por WhatsApp.</p>
      <a href="/" className="mt-4 block font-semibold text-orange-800 underline">Iniciar sesión como cliente</a>
    </section>;
  }

  if (!hasValidAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-600 mx-auto mb-2"></div>
          <p className="text-gray-600">Redirigiendo al login...</p>
        </div>
      </div>
    );
  }
  
  return (
    <>
      {children}
    </>
  );
}
