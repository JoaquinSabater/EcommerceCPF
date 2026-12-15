'use client';

import {Suspense} from 'react';
import {useSearchParams} from 'next/navigation';
import ProspectAccess from '@/components/ProspectAccess';

function Entry() {
  const token = useSearchParams().get('token');
  return <ProspectAccess key={token} token={token} />;
}

export default function ProspectoOrderPage() {
  return <Suspense fallback={<p role="status">Validando acceso…</p>}><Entry /></Suspense>;
}
