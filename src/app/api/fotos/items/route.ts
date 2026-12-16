import type {NextRequest} from 'next/server';
import {photoItems,photoUnavailable} from '@/lib/photoStaff169';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){
  try{return await photoItems(req)}catch{return photoUnavailable()}
}
