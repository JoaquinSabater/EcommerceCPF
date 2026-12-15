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

// Contrato adicional solo de lectura. Los términos y códigos no se escriben en la URL.
export async function POST(request:Request){
  if(process.env.GUEST_SEARCH_V151!=='1'||process.env.GUEST_CART_ENABLED!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1')return json({error:'No disponible'},404);
  const invalid=()=>json({error:'Consulta inválida'},400);
  const size=Number(request.headers.get('content-length'));
  if(!Number.isInteger(size)||size<2||size>16384||request.headers.get('content-type')!=='application/json')return invalid();
  const {parseSearch,searchGuestPage,StalePage}=await import('@/lib/guestSearch');
  try{
    const body=parseSearch(await request.json().catch(()=>null));
    if(!body)return invalid();
    const {db}=await import('@/data/mysql');
    return json(await searchGuestPage(db,body,process.env.GUEST_SHOW_PRICES==='1'));
  }catch(err){
    if(err instanceof StalePage)return json({code:'REFRESH'},409);
    return json({error:'El catálogo no está disponible en este momento'},503);
  }
}
