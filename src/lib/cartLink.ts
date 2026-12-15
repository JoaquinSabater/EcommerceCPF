import { createHash, randomBytes } from 'node:crypto';
import type { CartDraft } from './cartDraft';
import type { resolveCartDraft } from './resolveCartDraft';

// Sólo servidor. El adaptador de sesión acredita la identidad y el flujo de
// negocio verifica la solicitud y la aprobación. No aceptar esos datos del link.
export type CartLinkAccount = Readonly<{
  role: 'cliente' | 'prospecto';
  subject: string;
  enabled: true;
}>;
type Selection = Readonly<{
  recipient: string;
  expiresAtMs: number;
  items: readonly Readonly<{ sku: string; cantidad: number; unitCents: number }>[];
}>;
type Version = Readonly<{ seriesId: string; revision: number }>;
export type CartLinkApproval = Version & Selection & Readonly<{ requested: true; approved: true }>;
export type StoredCartLink = Version & Readonly<{
  digest: string;
  record: Selection & Readonly<{ active: true }>;
}>;

export interface CartLinkRepository {
  // Atómico por (destinatario, serie). Aceptar sólo una revisión estrictamente
  // mayor, con hash único, e invalidar la anterior en la misma operación.
  // Mantener la última revisión aun tras vencimiento o revocación.
  publishIfNewer(entry: StoredCartLink): Promise<boolean>;
  // Devolver únicamente la revisión activa e inmutable del destinatario.
  currentFor(digest: string, recipient: string): Promise<StoredCartLink | null>;
}
export type CartLinkDependencies = {
  repository: CartLinkRepository;
  loadCatalog(account: CartLinkAccount, skus: readonly string[]): Promise<unknown>;
  resolveCartDraft: typeof resolveCartDraft;
  now?: () => number;
};

const unavailable = () => new Error('Enlace no disponible');
const hash = (ref: string) => createHash('sha256').update(ref).digest('hex');
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
function check(valid: unknown): asserts valid {
  if (!valid) throw unavailable();
}

function session(input: CartLinkAccount): CartLinkAccount {
  const { role, subject, enabled } = input;
  check(enabled === true && (role === 'cliente' || role === 'prospecto') &&
    typeof subject === 'string' && subject.startsWith(role + ':') &&
    /^(cliente|prospecto):[A-Za-z0-9_-]+$/.test(subject));
  return { role, subject, enabled };
}

function selection(input: Selection, user: CartLinkAccount, now: number): StoredCartLink['record'] {
  const { recipient, expiresAtMs, items } = input;
  check(recipient === user.subject && positive(now) && positive(expiresAtMs) && expiresAtMs > now);
  check(Array.isArray(items) && items.length > 0 && items.length <= 20);
  const seen = new Set<string>();
  const lines = [];
  for (const item of items) {
    const { sku, cantidad, unitCents } = item;
    check(typeof sku === 'string' && /^[A-Z0-9]{7,30}$/.test(sku) && !seen.has(sku));
    check(positive(cantidad) && cantidad <= 9999 && positive(unitCents));
    seen.add(sku);
    lines.push({ sku, cantidad, unitCents });
  }
  return { recipient, expiresAtMs, active: true, items: lines };
}

// Devuelve sólo la referencia opaca. La URL y el envío quedan fuera del módulo.
export async function issueCartLink(
  approval: CartLinkApproval, account: CartLinkAccount, deps: CartLinkDependencies,
): Promise<string> {
  try {
    const user = session(account);
    const { seriesId, revision, approved, requested } = approval;
    check(approved === true && requested === true && positive(revision));
    check(typeof seriesId === 'string' && seriesId.trim().length > 0);
    const now = deps.now ?? Date.now;
    const record = selection(approval, user, now());
    const catalog = await deps.loadCatalog(user, record.items.map(i => i.sku));
    deps.resolveCartDraft(record, user, catalog, now());
    const reference = randomBytes(32).toString('base64url');
    const entry = { seriesId, revision, digest: hash(reference), record };
    check(await deps.repository.publishIfNewer(entry) === true);
    return reference;
  } catch {
    throw unavailable();
  }
}

// Reabrir sólo vuelve a validar la selección. No escribe ni finaliza el pedido.
export async function readCartLink(
  reference: unknown, account: CartLinkAccount, deps: CartLinkDependencies,
): Promise<CartDraft> {
  try {
    const user = session(account);
    check(typeof reference === 'string' && /^[A-Za-z0-9_-]{43}$/.test(reference));
    const digest = hash(reference);
    const now = deps.now ?? Date.now;
    const getCurrent = async () => {
      const entry = await deps.repository.currentFor(digest, user.subject);
      check(entry && entry.digest === digest && entry.record.active === true &&
        positive(entry.revision) && typeof entry.seriesId === 'string' && entry.seriesId.trim());
      return { seriesId: entry.seriesId, revision: entry.revision,
        record: selection(entry.record, user, now()) };
    };
    const before = await getCurrent();
    const catalog = await deps.loadCatalog(user, before.record.items.map(i => i.sku));
    // Si cambió la revisión o se revocó durante la consulta, descartar el resultado.
    const after = await getCurrent();
    check(JSON.stringify(before) === JSON.stringify(after));
    return deps.resolveCartDraft(after.record, user, catalog, now());
  } catch {
    throw unavailable();
  }
}
