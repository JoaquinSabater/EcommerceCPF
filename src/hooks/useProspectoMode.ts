'use client';

import {useEffect, useState} from 'react';
import {usePathname} from 'next/navigation';
import {clearVisit, currentVisit, type Visit} from '@/components/visitSession';

// La página de entrada valida el enlace una sola vez, antes de montar la tienda.
export function useProspectoMode() {
  const path = usePathname();
  const [visit, setVisit] = useState<Visit | null>(null);
  const [needsNewLink, setNeedsNewLink] = useState(false);
  useEffect(() => {
    const next = path.startsWith('/stock-ambulante') ? null : currentVisit(window.localStorage);
    setNeedsNewLink(next === 'blocked');
    setVisit(next === 'blocked' ? null : next);
  }, [path]);

  const clearProspectoSession = () => {
    clearVisit(window.localStorage);
    setNeedsNewLink(false);
    setVisit(null);
  };

  return {
    needsNewLink,
    isProspectoMode: !!visit && !visit.isChatbot,
    isChatbotMode: !!visit?.isChatbot,
    prospectoData: visit?.prospecto ?? null,
    clearProspectoSession,
    clearAndReload() {
      clearProspectoSession();
      window.location.reload();
    }
  };
}
