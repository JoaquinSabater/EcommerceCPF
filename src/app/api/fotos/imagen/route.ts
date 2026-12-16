import {photoAccess,lockPhotoSession} from '@/lib/photoStaff169';
import {photoHandler} from '@/lib/photoHandler169';

export const runtime='nodejs';
export const dynamic='force-dynamic';

const photos=photoHandler(async req=>{
  const who=await photoAccess(req);
  if(who instanceof Response)return who;
  return {role:'staff',actor:who.actor,origin:who.origin,lock:cx=>lockPhotoSession(cx,who)};
});

export const GET=photos.GET;
export const POST=photos.POST;
