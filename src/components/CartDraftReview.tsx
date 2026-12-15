"use client";
import { useEffect, useRef, useState } from "react";
import { useCart, type CartItem } from "@/components/CartContext";
import { mismaSeleccion, prepararLineas, type CartDraft } from "@/lib/cartDraft";

type Props = {
  // El cargador obtiene el borrador de la sesión actual en cada llamada.
  // El padre remonta este componente al cambiar la referencia o la cuenta.
  load: () => Promise<CartDraft>;
  scope: string;
};

const unavailable = "No pudimos validar esta propuesta. Pedí una revisión por WhatsApp.";
const price = (cents: number) => "USD " + (cents / 100).toFixed(2).replace(".", ",");
const subtotal = (item: CartItem) => Math.round(item.precio_venta * 100) * item.cantidad;

export default function CartDraftReview({load, scope}: Props) {
  const {cart, cartSaved, draftScope, importCartDraft} = useCart();
  const [rows, setRows] = useState<CartItem[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const submitting = useRef(false);

  useEffect(() => {
    const current = ++generation.current;
    setRows([]);
    setNotice("");
    setBusy(false);
    submitting.current = false;
    async function read() {
      try {
        if (!scope || draftScope !== scope) throw new Error();
        // Evita dos consultas al montar y desmontar en modo estricto.
        await Promise.resolve();
        if (generation.current !== current) return;
        const proposed = prepararLineas(await load());
        if (!Array.isArray(proposed)) throw new Error();
        if (generation.current === current) setRows(proposed);
      } catch {
        if (generation.current === current) setNotice(unavailable);
      }
    }
    void read();
    return () => { generation.current++; };
  }, [load, scope, draftScope]);

  async function confirm() {
    if (submitting.current || cart.length || !cartSaved || !rows.length || !scope || draftScope !== scope) return;
    const current = generation.current;
    submitting.current = true;
    setBusy(true);
    try {
      const verified = await load();
      if (generation.current !== current) return;
      const next = prepararLineas(verified);
      if (!Array.isArray(next) || !mismaSeleccion(rows, next) ||
        rows.some((r, i) => r.codigo_interno !== next[i].codigo_interno ||
          r.cartDraftId !== next[i].cartDraftId || r.cartDraftReadOnly !== next[i].cartDraftReadOnly ||
          r.modelo !== next[i].modelo || r.item_nombre !== next[i].item_nombre ||
          r.de_a_10 !== next[i].de_a_10 || r.subcategoria_id !== next[i].subcategoria_id)) {
        throw new Error();
      }
      const result = importCartDraft(verified, true);
      if (result !== "encolado" && result !== "ya_cargado") throw new Error();
    } catch {
      if (generation.current === current) {
        setNotice(unavailable);
        setRows([]);
      }
    } finally {
      if (generation.current === current) {
        submitting.current = false;
        setBusy(false);
      }
    }
  }

  if (notice) return <p role="alert" className="wa-alert">{notice}</p>;
  if (!rows.length) return <p role="status">Revisando los artículos…</p>;
  const same = mismaSeleccion(cart, rows);
  const units = rows.reduce((n, r) => n + r.cantidad, 0);
  const quantity = units === 1 ? "1 unidad" : units + " unidades";
  const models = rows.length === 1 ? "1 modelo" : rows.length + " modelos";
  const total = rows.reduce((n, r) => n + subtotal(r), 0);
  const status = !cartSaved ? "Comprobando el carrito…" : same
    ? "Esta selección ya está en tu carrito. Podés ajustar las cantidades."
    : cart.length ? "Acá ves la propuesta original de WhatsApp. Abrí tu carrito para ver las cantidades y el total actuales. Conservamos tus cambios."
    : rows.some(row => row.cartDraftReadOnly)
      ? "Podés revisar la selección y editar cantidades. Esta prueba no permite enviar el pedido."
      : "Revisá los artículos antes de agregarlos. El pedido se confirma por separado.";

  return <section aria-label="Propuesta de WhatsApp" className="wa-review">
    <div className="wa-summary">
      <div><strong>{models} · {quantity}</strong><small>Precio base con IVA · Envío aparte</small></div>
      <strong>{price(total)}</strong>
    </div>
    <p role="status" className="wa-message">{status}</p>
    {!cart.length && <button type="button" className="wa-action" onClick={confirm}
      disabled={busy || !cartSaved}>{busy ? "Verificando…" : "Agregar " + quantity + " al carrito"}</button>}
    <ol className="wa-list">
      {rows.map(row => <li key={row.codigo_interno}>
        <div><b>{row.modelo}</b><small>{row.item_nombre} · {row.codigo_interno}</small></div>
        <span>{row.cantidad} × {price(Math.round(row.precio_venta * 100))}</span>
        <b>{price(subtotal(row))}</b>
      </li>)}
    </ol>
  </section>;
}
