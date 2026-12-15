"use client";

import {useEffect, useRef, useState} from 'react';
import {useCart} from '@/components/CartContext';
import {linkedSnapshot, stillLinked, verifiedClient} from '@/components/cartReference';
import styles from './revision.module.css';

export default function DiscardSelection() {
  const {cart, cartSaved, draftScope, discardLinkedDraft} = useCart();
  const [pending, setPending] = useState<ReturnType<typeof linkedSnapshot>>(null);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState(false);
  const check = useRef<AbortController | null>(null);
  const snapshot = linkedSnapshot(draftScope, cart);
  const current = pending && pending.scope === draftScope && pending.cart === cart;

  useEffect(() => {
    setPending(null);
    setBusy(false);
    setWarning(false);
    return () => { check.current?.abort(); check.current = null; };
  }, [cart, draftScope]);

  async function confirm() {
    if (!current || !cartSaved || !pending || check.current) return;
    const request = new AbortController();
    check.current = request;
    setBusy(true);
    try {
      const verified = await verifiedClient(request.signal);
      if (request.signal.aborted) return;
      if (!stillLinked(window.localStorage, verified, pending, cart) ||
          !discardLinkedDraft(cart, pending.encoded, pending.scope)) setWarning(true);
    } catch {
      if (!request.signal.aborted) setWarning(true);
    } finally {
      if (check.current === request) {
        check.current = null;
        setBusy(false);
        setPending(null);
      }
    }
  }

  if (!snapshot) return null;
  return (
    <section aria-label="Selección guardada" className={styles.discard}>
      {warning && <p role="alert">No se descartó la selección. Recargá la página y revisá la cuenta y el carrito.</p>}
      {!current ? (
        <button type="button" disabled={!cartSaved} onClick={() => {
          setWarning(false);
          setPending(snapshot);
        }}>Descartar selección de WhatsApp</button>
      ) : (
        <>
          <p role="status">Vas a quitar la selección guardada en este carrito y sus cambios
            ({cart.length} {cart.length === 1 ? 'modelo' : 'modelos'}, {cart.reduce((n, row) => n + row.cantidad, 0)} unid.).
            Los pedidos ya realizados quedan intactos.</p>
          <button type="button" disabled={busy} onClick={() => setPending(null)}>Conservar mi carrito</button>
          <button type="button" disabled={busy || !cartSaved} onClick={confirm}>
            {busy ? 'Verificando…' : 'Confirmar descarte'}
          </button>
        </>
      )}
    </section>
  );
}
