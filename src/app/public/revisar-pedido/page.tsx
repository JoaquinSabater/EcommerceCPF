"use client";

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useCart } from '@/components/CartContext';
import { useCartPilot } from '@/components/CartPilotProvider';
import CartLinkReview from '@/components/CartLinkReview';
import { referenceFor } from '@/components/cartReference';
import DiscardSelection from './DiscardSelection';
import styles from './revision.module.css';

export default function ReviewPage() {
  const pilot = useCartPilot();
  const {cart, draftScope, setCartOpen, cartSaved} = useCart();
  const [reference, setReference] = useState<string | null | undefined>();
  const accessible = typeof pilot === 'object' && pilot.scope === draftScope;

  useEffect(() => {
    try {
      if (draftScope && accessible) {
        setReference(referenceFor(window.sessionStorage, draftScope));
      } else setReference(null);
    } catch {
      setReference(null);
    }
  }, [accessible, draftScope]);

  const showCart = accessible && cart.length > 0;

  return (
    <div className="bg-slate-50 min-h-screen">
      <section className={styles.review} aria-labelledby="title-review">
        <div className="text-xs font-bold uppercase tracking-widest text-orange-800">WhatsApp</div>
        <h1 id="title-review" className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900">Revisá tu selección</h1>
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
          {typeof pilot === 'object' && pilot.legacy && (
            <p className="mb-4 text-sm text-slate-700">Hay un carrito anterior en este navegador. Quedó guardado por separado porque no pudimos verificar a quién pertenece.</p>
          )}
          {reference === undefined ? <p role="status">Revisando el enlace…</p>
            : accessible && draftScope && reference
              ? <CartLinkReview reference={reference} scope={draftScope} />
              : <p role="alert">Esta propuesta no está disponible. Abrí el enlace con la cuenta destinataria o pedí una revisión por WhatsApp.</p>}
          {showCart && (
            <button type="button" disabled={!cartSaved} onClick={() => setCartOpen(true)}
              className={styles.open}>Ver mi carrito</button>
          )}
          {showCart && <DiscardSelection />}
        </div>
        <Link href="/public" className="mt-6 inline-block font-semibold text-orange-800 underline underline-offset-4">Ir al catálogo</Link>
      </section>
    </div>
  );
}
