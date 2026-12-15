import type {NextRequest} from 'next/server';
import {cartApplication} from '@/lib/cartApplication';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  return cartApplication(request,'revisar');
}
