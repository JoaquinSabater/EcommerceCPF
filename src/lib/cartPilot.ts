// Servidor exclusivamente. Ningún parámetro que identifica al cliente se recibe de la URL.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CartLinkAccount, CartLinkApproval } from './cartLink';

export type PilotConfig = {
  origin: string;
  allowed: ReadonlySet<number>;
  signingKey: string;
  maxSeconds: number;
  minimumCents: number;
  allowCheckout: boolean;
};

const integer = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
function decimal(s: string | undefined, zero = false) {
  if (!s || !/^(0|[1-9][0-9]*)$/.test(s) || !(integer(Number(s)) || (zero && s === '0'))) throw Error();
  return Number(s);
}

export function pilotConfig(env: Record<string,string|undefined>): PilotConfig | null {
  try {
    if (env.CART_PILOT_ENABLED !== '1' || env.NEXT_PUBLIC_CART_PILOT !== '1') return null;
    const origin = env.CART_PILOT_ORIGIN || '';
    if (!origin.startsWith('https://') || new URL(origin).origin !== origin) return null;
    const allowed = new Set((env.CART_PILOT_CLIENT_IDS ?? '').split(',').map(s => decimal(s.trim())));
    const signingKey = env.CART_PILOT_SIGNING_KEY ?? '';
    if (!env.JWT_SECRET || !/^[0-9a-f]{64}$/.test(signingKey) || signingKey === env.JWT_SECRET) return null;
    const maxSeconds = decimal(env.CART_PILOT_MAX_SECONDS);
    const minimumCents = decimal(env.CART_PILOT_MIN_CENTS,true);
    if (!Number.isSafeInteger(maxSeconds * 1000)) return null;
    return {origin, allowed, signingKey, maxSeconds, minimumCents,
      allowCheckout: env.CART_PILOT_CHECKOUT === '1'};
  } catch { return null; }
}

export function privateResult(body?: object, status = body ? 200 : 404) {
  return Response.json(body || {error:'Propuesta no disponible'}, {
    status, headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'},
  });
}

type Internal = {
  account: (id: number) => Promise<CartLinkAccount|null>;
  issue: (approval: CartLinkApproval, account: CartLinkAccount) => Promise<string>;
  revoke: (recipient: string, seriesId: string, revision: number) => Promise<boolean>;
};
const exact = (v: unknown, names: string[]): v is Record<string,unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === names.length &&
  names.every(k=>Object.hasOwn(v,k));

async function bounded(req: Request) {
  if (Number(req.headers.get('content-length')) > 8192) throw Error();
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  let n=0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > 8192) { await reader.cancel(); throw Error(); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}

// La firma cubre el destino, la operación, el instante y los bytes exactos.
// La escritura condicional del repositorio impide volver a emitir la misma revisión.
export async function internalCart(req: Request, config: PilotConfig, deps: Internal, now = Date.now()) {
  try {
    const endpoint = config.origin + '/api/carrito/interno';
    const clock = req.headers.get('x-cpf-time') || '';
    const signature = req.headers.get('x-cpf-signature') || '';
    if (req.method !== 'POST' || req.url !== endpoint || req.headers.has('origin') ||
        req.headers.has('cookie') || req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' ||
        !/^[0-9]{13}$/.test(clock) || Math.abs(now - Number(clock)) > 60000 ||
        !/^[a-f0-9]{64}$/.test(signature)) return privateResult();
    const raw = await bounded(req);
    const expected = createHmac('sha256',Buffer.from(config.signingKey,'hex'))
      .update('POST\n'+endpoint+'\n'+clock+'\n').update(raw).digest();
    if (!timingSafeEqual(expected,Buffer.from(signature,'hex'))) return privateResult();

    const body = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
    const keys = ['action','clientId','seriesId','revision'];
    const {action,clientId,seriesId,revision} = body;
    if (!integer(clientId) || !config.allowed.has(clientId) || !integer(revision) ||
        typeof seriesId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(seriesId)) return privateResult();
    const recipient = 'cliente:' + clientId;
    if (action === 'revoke' && exact(body,keys)) {
      const revoked = await deps.revoke(recipient, seriesId, revision);
      return revoked ? privateResult({revoked:true}) : privateResult();
    }
    if (action !== 'issue' || !exact(body,[...keys,'requested','approved','items','expiresAtMs'])) return privateResult();
    const {requested,approved,items,expiresAtMs} = body;
    if (requested !== true || approved !== true || !integer(expiresAtMs) || expiresAtMs <= now ||
        expiresAtMs - now > config.maxSeconds*1000 || !Array.isArray(items) || !items.length || items.length>20)
      return privateResult();
    let total = 0;
    const unique = new Set<string>();
    const lines = items.map(item => {
      if(!exact(item,['sku','cantidad','unitCents'])) throw Error();
      const {sku,cantidad,unitCents}=item;
      if(typeof sku !== 'string' || !/^[A-Z0-9]{7,30}$/.test(sku) || unique.has(sku) ||
          !integer(cantidad) || cantidad>9999 || !integer(unitCents)) throw Error();
      unique.add(sku);
      total+=cantidad*unitCents;
      return {sku,cantidad,unitCents};
    });
    if (!integer(total) || total<config.minimumCents) return privateResult();
    const account = await deps.account(clientId);
    if (!account?.enabled || account.role !== 'cliente' || account.subject !== recipient) return privateResult();
    const reference = await deps.issue({recipient,seriesId,revision,expiresAtMs,requested,approved,items:lines},account);
    if (!/^[A-Za-z0-9_-]{43}$/.test(reference)) return privateResult();
    return privateResult({url:config.origin + '/#pedido=' + reference});
  } catch { return privateResult(); }
}
