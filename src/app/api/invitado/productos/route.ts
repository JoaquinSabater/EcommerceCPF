import { getGuestCatalog, isGuestSku } from '@/lib/guestCatalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function json(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export async function GET(request: Request) {
  if (process.env.GUEST_CART_ENABLED !== '1' || process.env.NEXT_PUBLIC_GUEST_CART !== '1') {
    return json({ error: 'No disponible' }, 404);
  }
  const params = new URL(request.url).searchParams;
  const cursors = params.getAll('after');
  if (Array.from(params.keys()).some(key => key !== 'after') || cursors.length > 1 ||
      (cursors.length === 1 && !isGuestSku(cursors[0]))) {
    return json({ error: 'Consulta inválida' }, 400);
  }
  try {
    const { db } = await import('@/data/mysql');
    const result = await getGuestCatalog(db, cursors[0], process.env.GUEST_SHOW_PRICES === '1');
    return json(result);
  } catch {
    return json({ error: 'El catálogo no está disponible en este momento' }, 503);
  }
}
