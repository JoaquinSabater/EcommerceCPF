import type { NextRequest } from 'next/server';
import { middleware as checkAccess } from '../middleware';

// Next resuelve el middleware al lado de src/app. Las páginas anteriores
// mantienen sus controles, incluidas las visitas sin cookie en RouteGuard.
export function middleware(request: NextRequest) {
  return checkAccess(request);
}

export const config = {
  matcher: [
    '/invitado',
    '/invitado/seleccion',
    '/api/invitado/seleccion',
    '/api/invitado/arm',
    '/api/invitado/productos',
    '/api/invitado/catalogos',
    '/api/invitado/cotizacion',
    '/invitado/activar',
    '/api/invitado/activar',
    '/api/invitado/cuenta',
    '/api/invitado/revisar',
    '/api/invitado/confirmar',
  ],
};
