// 1.5.10 · Consulta acotada a los maestros del banco aislado.
import {requireGuestLab} from '@/lib/guestCatalog';
import {requirePending} from '@/lib/guestPending';
import type {RowDataPacket} from 'mysql2/promise';

export const dynamic='force-dynamic';
export const runtime='nodejs';

function json(body:unknown,status=200){
  return Response.json(body,{status,headers:{
    'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff',
    'X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'
  }});
}

export async function GET(req:Request){
  const off=()=>json({error:'No disponible'},404);
  if(process.env.GUEST_CART_ENABLED!=='1'||process.env.NEXT_PUBLIC_GUEST_CART!=='1'||
    process.env.GUEST_WHATSAPP_V155!=='1')return off();
  try{requirePending()}catch{return off()}
  const params=new URL(req.url).searchParams;
  const id=params.get('provincia_id');
  if(params.size>0&&(params.size!==1||!id||!/^[1-9]\d{0,9}$/.test(id)||Number(id)>2147483647))
    return json({error:'Provincia inválida'},400);
  try{
    const {db}=await import('@/data/mysql');
    const cx=await db.getConnection();
    try{
      await requireGuestLab(cx);
      if(id){
        const [localidades]=await cx.execute<RowDataPacket[]>(
          'SELECT id,nombre,provincia_id,CAST(codigopostal AS CHAR) codigopostal FROM localidad WHERE provincia_id=? ORDER BY nombre,id',
          [Number(id)]);
        return json({localidades});
      }
      const [provincias]=await cx.execute<RowDataPacket[]>('SELECT id,nombre FROM provincia ORDER BY nombre,id');
      const [iva]=await cx.execute<RowDataPacket[]>('SELECT id,descripcion FROM condiciones_iva ORDER BY descripcion,id');
      return json({provincias,iva});
    }finally{cx.release()}
  }catch{return json({error:'Catálogos temporalmente no disponibles'},503)}
}
