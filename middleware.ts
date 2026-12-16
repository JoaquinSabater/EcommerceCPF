import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const guestEnabled = process.env.GUEST_CART_ENABLED === '1' && process.env.NEXT_PUBLIC_GUEST_CART === '1';
  const readPage = request.method === 'GET' || request.method === 'HEAD';
  const noStore = { 'Cache-Control': 'private, no-store' };
  
  // 🛡️ PROTECCIÓN ANTI-BOT: Bloquear user-agents sospechosos
  const userAgent = request.headers.get('user-agent') || '';
  const suspiciousAgents = [
    'python-requests',
    'curl/',
    'wget/',
    'scrapy',
    'bot',
    'crawler',
    'spider',
    'nikto',
    'sqlmap',
    'nmap'
  ];
  
  const isSuspicious = suspiciousAgents.some(agent => 
    userAgent.toLowerCase().includes(agent.toLowerCase())
  );
  
  // Permitir curl/wget solo en desarrollo
  const isDev = process.env.NODE_ENV === 'development';
  if (isSuspicious && !isDev && pathname.startsWith('/api/')) {
    const ip = request.headers.get('x-forwarded-for') || 
               request.headers.get('x-real-ip') || 
               'unknown';
    
    console.error(`🚨 BOT BLOQUEADO - IP: ${ip} - User-Agent: ${userAgent} - Path: ${pathname}`);
    
    return NextResponse.json(
      { error: 'Forbidden' },
      { status: 403 }
    );
  }
  

  const authAPIs = [
    '/api/auth/login',
    '/api/auth/forgot-password',
    '/api/auth/reset-password', 
    '/api/auth/set-password',
    '/api/detalle',
  ];
  
  const prospectoAPIs = [
    '/api/prospectos/validate-token',
  ];

  const staticPaths = [
    '/_next',
    '/favicon.ico',
    '/static',
    '/images',
    '/auth/forgot-password',
    '/auth/set-password',
    '/auth/reset-password',
    '/stock-ambulante'  // Permitir acceso sin autenticación (usa su propio sistema de tokens)
  ];
  
  // Debug log para stock-ambulante
  if (pathname.includes('stock-ambulante')) {
    console.log('🔍 Acceso a stock-ambulante:', {
      pathname,
      matchesStaticPath: staticPaths.some(path => pathname.startsWith(path))
    });
  }
  
  if (staticPaths.some(path => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  if (pathname === '/invitado/seleccion' || pathname === '/api/invitado/seleccion' || pathname === '/api/invitado/arm') {
    if (!guestEnabled || process.env.GUEST_WHATSAPP_V155 !== '1')
      return new NextResponse(null, {status:404,headers:noStore});
    if (pathname === '/invitado/seleccion' ? !readPage : request.method !== 'POST')
      return new NextResponse(null, {status:405,headers:noStore});
    // La ruta de servidor verifica la firma del ARM. La otra exige sesión o verificación del titular.
    const response=NextResponse.next();
    response.headers.set('Cache-Control','private, no-store');
    response.headers.set('Referrer-Policy','no-referrer');
    response.headers.set('X-Frame-Options','DENY');
    response.headers.set('X-Robots-Tag','noindex');
    return response;
  }

  if (pathname === '/api/invitado/activar' || pathname === '/invitado/activar') {
    if (!guestEnabled || process.env.GUEST_NOTICES_V163 !== '1' ||
        process.env.NEXT_PUBLIC_GUEST_NOTICES_V163 !== '1' || request.nextUrl.search)
      return new NextResponse(null, {status:404, headers:noStore});
    if (pathname === '/invitado/activar' ? !readPage : request.method !== 'POST')
      return new NextResponse(null, {status:405, headers:noStore});
    const res = NextResponse.next();
    res.headers.set('Cache-Control','private, no-store');
    res.headers.set('Referrer-Policy','no-referrer');
    res.headers.set('X-Frame-Options','DENY');
    res.headers.set('X-Robots-Tag','noindex, nofollow');
    return res;
  }

  const cuenta165=guestEnabled && process.env.GUEST_ACCOUNT_V165==='1' && process.env.NEXT_PUBLIC_GUEST_ACCOUNT_V165==='1';
  if (pathname === '/api/invitado/cuenta') {
    if (!cuenta165) return new NextResponse(null,{status:404,headers:noStore});
    if (request.method!=='POST') return new NextResponse(null,{status:405,headers:{...noStore,Allow:'POST'}});
    return NextResponse.next();
  }

  if (pathname === '/api/invitado/cotizacion') {
    if (!guestEnabled || process.env.NEXT_PUBLIC_GUEST_ARS_V161 !== '1' ||
        process.env.GUEST_ARS_V161 !== '1' || process.env.GUEST_SHOW_PRICES !== '1')
      return new NextResponse(null, {status:404,headers:noStore});
    if (request.method !== 'GET') return new NextResponse(null, {status:405,headers:{...noStore,Allow:'GET'}});
    return NextResponse.next();
  }

  if (pathname === '/api/invitado/catalogos') {
    if (!guestEnabled || process.env.GUEST_WHATSAPP_V155 !== '1' || process.env.GUEST_PROFILE_V1510 !== '1' || process.env.GUEST_PENDING_V158 !== '1')
      return new NextResponse(null, {status:404,headers:noStore});
    if (request.method !== 'GET') return new NextResponse(null, {status:405,headers:{...noStore, Allow:'GET'}});
    return NextResponse.next();
  }

  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/invitado/productos' || pathname === '/api/invitado/revisar' ||
        pathname === '/api/invitado/confirmar') {
      if (!guestEnabled) return NextResponse.json({ error: 'No disponible' }, { status: 404, headers: noStore });
      if (pathname === '/api/invitado/productos' && request.method === 'GET') return NextResponse.next();
      if (pathname === '/api/invitado/productos' && request.method === 'POST' &&
          process.env.GUEST_SEARCH_V151 === '1' && request.headers.get('content-type') === 'application/json') return NextResponse.next();
      if (pathname !== '/api/invitado/productos' && request.method === 'POST' &&
          cuenta165 && request.cookies.has('__Secure-cpf-cuenta')) return NextResponse.next();
      if (pathname !== '/api/invitado/productos' && request.method === 'POST' &&
          (!request.cookies.get('auth_user')?.value || !request.cookies.get('auth_token')?.value)) {
        return NextResponse.json({ code: 'LOGIN' }, { status: 401, headers: noStore });
      }
      // Las cookies no validan la sesión. Los handlers comprueban identidad y habilitación.
    }
    // Transporte de servidor a servidor. La ruta valida la firma, vigencia y cuenta
    // antes de acceder a datos. No se usa una cookie de cliente para emitir enlaces.
    if (pathname === '/api/carrito/interno' && request.method === 'POST' &&
        process.env.CART_PILOT_ENABLED === '1' && request.headers.has('x-cpf-signature') &&
        request.headers.has('x-cpf-time') && !request.headers.has('cookie') && !request.headers.has('origin')) {
      return NextResponse.next();
    }

    const isAuthAPI = authAPIs.some(path => pathname.startsWith(path));
    if (isAuthAPI) {
      return NextResponse.next();
    }

    const userCookie = request.cookies.get('auth_user');
    const tokenCookie = request.cookies.get('auth_token');
    const hasUserAuth = userCookie && tokenCookie;

    const isProspectoAPI = prospectoAPIs.some(path => pathname.startsWith(path));
    const prospectoToken = request.cookies.get('prospecto_token');
    const hasProspectoAuth = isProspectoAPI && prospectoToken;

    if (hasUserAuth || hasProspectoAuth) {
      const response = NextResponse.next();
      
      response.headers.set('X-Content-Type-Options', 'nosniff');
      response.headers.set('X-Frame-Options', 'DENY');
      response.headers.set('X-XSS-Protection', '1; mode=block');
      response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      
      return response;
    }

    console.warn('🚨 INTENTO DE ACCESO NO AUTORIZADO A API:', {
      path: pathname,
      method: request.method,
      ip: request.headers.get('x-forwarded-for') || 'unknown',
      userAgent: request.headers.get('user-agent')
    });

    return NextResponse.json(
      { 
        error: 'Not Found',
        message: 'La ruta solicitada no existe'
      },
      { status: 404 }
    );
  }
  
  // Verificar autenticación para rutas de página
  const userCookie = request.cookies.get('auth_user');
  const tokenCookie = request.cookies.get('auth_token');
  if (pathname === '/invitado') {
    if (!guestEnabled) return NextResponse.redirect(new URL('/', request.url), { headers: noStore });
    if (!readPage) return new NextResponse(null, { status: 405, headers: { ...noStore, Allow: 'GET, HEAD' } });
    return NextResponse.next();
  }
  
  // Si hay autenticación válida, permitir acceso
  if (userCookie && tokenCookie) {
    return NextResponse.next();
  }

  if (guestEnabled && readPage && (pathname === '/public' || pathname === '/public/carrito')) {
    const token = request.nextUrl.searchParams.get('token');
    if (token !== null) {
      const entry = new URL('/', request.url);
      entry.searchParams.set('token', token);
      return NextResponse.redirect(entry, { headers: noStore });
    }
    if (!userCookie && !tokenCookie && !request.cookies.has('prospecto_token')) {
      return NextResponse.redirect(new URL('/invitado', request.url), { headers: noStore });
    }
  }
  
  // Si no hay autenticación y NO está en la raíz, redirigir a la raíz (login)
  if (pathname !== '/') {
    const loginUrl = new URL('/', request.url);
    return NextResponse.redirect(loginUrl);
  }
  
  // Si está en la raíz sin autenticación, permitir (para mostrar login)
  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * ✅ OPTIMIZADO: Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, *.png, *.jpg, *.jpeg, *.svg, *.webp (imágenes)
     * - *.woff, *.woff2, *.ttf (fuentes)
     * - *.css, *.js (assets compilados)
     * 
     * Esto reduce latencia en cada request y ahorra Edge Requests
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.png|.*\\.jpg|.*\\.jpeg|.*\\.svg|.*\\.webp|.*\\.woff|.*\\.woff2|.*\\.ttf|.*\\.ico).*)',
  ],
};
