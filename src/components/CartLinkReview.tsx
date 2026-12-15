"use client";

import { useCallback } from "react";
import CartDraftReview from "@/components/CartDraftReview";
import { fetchCartDraft } from "@/lib/cartReviewTransport";

// El llamador obtiene scope de la cuenta verificada. Usar el mismo scope en CartProvider.
// No montar para accesos de consulta ni hasta habilitar el adaptador privado del servidor.
export default function CartLinkReview({ reference, scope }: { reference: string; scope: string }) {
  const load = useCallback(() => fetchCartDraft(reference, scope), [reference, scope]);
  return <CartDraftReview key={scope + "/" + reference} load={load} scope={scope} />;
}
