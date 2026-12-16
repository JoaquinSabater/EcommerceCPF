import {requireAdmin} from '@/lib/auth';
import {photoHandler} from '@/lib/photoHandler169';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const photos=photoHandler(async req=>{
  const auth=requireAdmin(req);
  if(auth instanceof Response)return auth;
  if(auth.user.authenticatedByPassword!==true)
    return Response.json({error:'Ingresá con tu cuenta de administración y contraseña.'},{
      status:403,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex'}
    });
  return {role:'admin',actor:auth.user.id,origin:new URL(req.url).origin};
});

export const GET=photos.GET;
export const POST=photos.POST;
