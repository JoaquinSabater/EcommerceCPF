// El enlace sólo identifica una propuesta. Ni el fragmento ni el almacenamiento
// del navegador conceden acceso. El servidor valida el destinatario cada vez.
export const reviewPath = '/public/revisar-pedido';
const pending = 'cpf:carrito:pendiente';
const inReview = 'cpf:carrito:revision';
const valid = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const clientScope = (scope: string) => /^cliente:[1-9]\d*$/.test(scope);

// Son dos fases distintas. Un intento sin sesión no consume el enlace.
// Al volver de la autenticación se asocia la visualización a esa misma cuenta.
export function captureReference(tab: Storage, hash: string): boolean {
  if (!hash.startsWith('#pedido=')) return false;
  tab.removeItem(pending);
  tab.removeItem(inReview);
  const reference = hash.slice('#pedido='.length);
  if (!valid(reference)) return false;
  tab.setItem(pending, reference);
  return true;
}

export function destinationAfterLogin(tab: Storage): string {
  return valid(tab.getItem(pending)) ? reviewPath : '/public';
}

export function referenceFor(tab: Storage, scope: string): string | null {
  if (!clientScope(scope)) return null;
  const value = tab.getItem(pending);
  if (valid(value)) {
    tab.setItem(inReview, JSON.stringify({scope, value}));
    tab.removeItem(pending);
    return value;
  }
  try {
    const active = JSON.parse(tab.getItem(inReview) || 'null');
    if (active?.scope === scope && valid(active.value)) return active.value;
  } catch {
    // No intentar reconstruir el pedido a partir de almacenamiento dañado.
  }
  tab.removeItem(inReview);
  return null;
}

export function forgetReference(tab: Storage) {
  tab.removeItem(pending);
  tab.removeItem(inReview);
}

export function localClient(store: Storage): string | null {
  try {
    if (store.getItem('chatbot_mode') === 'true' || store.getItem('prospecto_mode') === 'true') return null;
    const user = JSON.parse(store.getItem('user') || 'null');
    const scope = 'cliente:' + user?.id;
    return clientScope(scope) && Number.isSafeInteger(Number(user?.id)) ? scope : null;
  } catch {
    return null;
  }
}

export function legacyCart(store: Storage): 'empty' | 'occupied' | 'unknown' {
  try {
    const raw = store.getItem('ecommerce_cart');
    if (raw === null) return 'empty';
    const saved = JSON.parse(raw);
    if (Array.isArray(saved) && saved.every(item => item && typeof item.codigo_interno === 'string' &&
      Number.isSafeInteger(item.cantidad) && item.cantidad > 0 && Number.isFinite(item.precio_venta))) {
      return saved.length ? 'occupied' : 'empty';
    }
  } catch {
    // Ante datos ilegibles se impide cualquier sobreescritura.
  }
  return 'unknown';
}

export async function verifiedClient(signal: AbortSignal): Promise<string | null> {
  const local = localClient(window.localStorage);
  if (!local || new URL(window.location.href).searchParams.has('token')) return null;
  const result = await fetch('/api/carrito/sesion', {
    method: 'GET', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
    redirect: 'error', referrerPolicy: 'no-referrer', signal
  });
  if (!result.ok) return null;
  const data = await result.json();
  return data?.scope === local && local === localClient(window.localStorage) ? local : null;
}

// No adoptar la clave genérica ni siquiera al ingresar con una cuenta nueva.
// Sólo se informa que ya existe, sin devolver productos ni importes.
export function pilotAccount(store: Storage, verified: string) {
  if (!clientScope(verified) || localClient(store) !== verified) return null;
  return {scope: verified, legacy: legacyCart(store) !== 'empty'};
}

type LinkedRow = {cartDraftId?: string; cantidad: number};
export function linkedSnapshot(scope: string | null, cart: readonly LinkedRow[]) {
  const id = cart[0]?.cartDraftId;
  if (!scope || !clientScope(scope) || !id || !/^[a-f0-9]{64}$/.test(id) ||
      cart.length > 20 || cart.some(row => row?.cartDraftId !== id ||
        !Number.isSafeInteger(row.cantidad) || row.cantidad < 1)) return null;
  return {scope, cart, encoded: JSON.stringify(cart)};
}

export function stillLinked(store: Storage, verified: string | null,
  expected: ReturnType<typeof linkedSnapshot>, current: readonly LinkedRow[]) {
  if (!expected || verified !== expected.scope || current !== expected.cart ||
      localClient(store) !== verified || JSON.stringify(current) !== expected.encoded) return false;
  try {
    return store.getItem('ecommerce_cart:wa:' + verified) === expected.encoded;
  } catch { return false; }
}
