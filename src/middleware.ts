import { NextResponse, type NextRequest } from 'next/server';
import { middleware as checkAccess } from '../middleware';

// Next resuelve el middleware al lado de src/app. Las páginas anteriores
// mantienen sus controles, incluidas las visitas sin cookie en RouteGuard.
export function middleware(request: NextRequest) {
  const path=request.nextUrl.pathname;
  const panel=path==='/fotos';
  const scoped=panel||path.startsWith('/api/fotos/');
  const staff=request.cookies.has('__Host-cpf-fotos169');
  if(scoped){
    const enabled=process.env.PHOTOS_STAFF_V169==='1'&&process.env.NEXT_PUBLIC_PHOTOS_STAFF_V169==='1'&&
      process.env.ADMIN_PHOTOS_V167==='1'&&process.env.NEXT_PUBLIC_ADMIN_PHOTOS_V167==='1';
    const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex',
      'X-Frame-Options':'DENY','Content-Security-Policy':"frame-ancestors 'none'"};
    if(!enabled)return new NextResponse(null,{status:404,headers});
    const res=NextResponse.next();
    for(const [key,value] of Object.entries(headers))res.headers.set(key,value);
    return res;
  }
  // La sesión de fotos no autoriza acceder a ningún otro panel ni API.
  if(staff&&(request.method==='GET'||request.method==='HEAD')&&path==='/logo_orange_on_transparent.png')
    return NextResponse.next();
  if(staff&&!path.startsWith('/_next/')&&path!=='/favicon.ico'){
    const headers={'Cache-Control':'private, no-store'};
    if(path.startsWith('/api/'))return NextResponse.json({error:'Sesión exclusiva de Fotos.'},{status:403,headers});
    return new NextResponse('Sesión exclusiva de Fotos. Volvé a /fotos y cerrá la sesión.',{status:403,headers});
  }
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
    '/fotos',
    '/api/fotos/:path*',
    {source:'/:path*',has:[{type:'cookie',key:'__Host-cpf-fotos169'}]},
  ],
};
