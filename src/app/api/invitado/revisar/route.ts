import type {NextRequest} from 'next/server';
import {handleGuest} from '@/lib/guestApplication';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const POST=(request:NextRequest)=>handleGuest(request,false);
