import type {NextRequest} from 'next/server';
import {cartApplication} from '@/lib/cartApplication';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest) {
  return cartApplication(request,'sesion');
}
