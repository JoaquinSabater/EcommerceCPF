import type {NextRequest} from 'next/server';
import {photoStatus,photoSignIn,photoUnavailable,photoReply} from '@/lib/photoStaff169';
import {getRateLimiter} from '@/lib/rate-limit';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
  try{return await photoStatus(req)}catch{return photoUnavailable()}
}
export async function POST(req:NextRequest){
  try{
    const ip=req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')?.split(',')[0].trim()||'local';
    if(!getRateLimiter().check('foto-login:'+ip,30,60000,60000).allowed)
      return photoReply(429,{error:'Esperá un minuto antes de volver a intentar.'});
    return await photoSignIn(req);
  }catch{return photoUnavailable()}
}
