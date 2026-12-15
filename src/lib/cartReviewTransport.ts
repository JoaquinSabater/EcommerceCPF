import type { CartDraft } from './cartDraft';
import type { CartLinkAccount } from './cartLink';

// Lectura privada de una referencia. El servidor obtiene la cuenta de su sesión.
// El identificador en el fragmento del enlace nunca se usa para iniciar sesión.
export type ReviewServices = {
  authenticate: (req: Request) => Promise<CartLinkAccount | null>;
  read: (reference: string, account: CartLinkAccount) => Promise<CartDraft>;
};
const valid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);

export function cartReviewHandler(services: ReviewServices, trustedOrigin: string) {
  const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
  const denied = () => Response.json({ error: 'Propuesta no disponible' }, { status: 404, headers });
  return async (req: Request) => {
    try {
      if (req.method !== 'POST' || !trustedOrigin.startsWith('https://') ||
          new URL(req.url).origin !== trustedOrigin || req.headers.get('origin') !== trustedOrigin ||
          req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
          Number(req.headers.get('content-length')) > 256) return denied();
      const account = await services.authenticate(req);
      if (!account?.enabled || !['cliente','prospecto'].includes(account.role)) return denied();
      const body = await req.text();
      if (body.length > 256) return denied();
      const input: unknown = JSON.parse(body);
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).length !== 1 || !('reference' in input) || !valid(input.reference)) return denied();
      const draft = await services.read(input.reference, account);
      return Response.json({ scope: account.subject, draft }, { headers });
    } catch {
      return denied();
    }
  };
}

// Consulta desde el navegador a una única ruta de la misma tienda.
export async function fetchCartDraft(reference: string, expectedScope: string): Promise<CartDraft> {
  if (!valid(reference) || !expectedScope) throw new Error('Referencia inválida');
  const result = await fetch('/api/carrito/revisar', {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
    redirect: 'error', referrerPolicy: 'no-referrer', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({reference}),
  });
  if (!result.ok) throw new Error('Propuesta no disponible');
  const data = await result.json();
  if (data?.scope !== expectedScope || !data.draft) throw new Error('Propuesta no disponible');
  return data.draft;
}
