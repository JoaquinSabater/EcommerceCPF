// Propuesta de exhibición. Sin persistencia ni efectos. Uso exclusivo detrás de un adaptador de servidor.
// El adaptador resuelve actor, roles, catálogo por público, historial y ranking ARM. Nunca desde el navegador.
// Debe guardar el resultado y el evento de aprobación juntos solo si la versión de base sigue vigente.
type Audience = 'guest' | 'customer';
type Product = Readonly<{
  sku: string;
  family: string;
  eligible: boolean; // Identidad, fotografía, condiciones de exhibición y lista verificadas.
  available: number;
  step: 1 | 10;
}>;
type Pick = Readonly<{sku: string; by: 'units' | 'amount'}>;
export type ExhibitionScope = Readonly<{
  family: string;
  audience: Audience;
  nowMs: number;
  catalogVersion: string;
  catalogExpiresMs: number;
  products: readonly Product[];
  // Salida por SKU del ranking mixto del ARM. Ya filtrada por continuidad y desempates.
  arm: Readonly<{
    verified: boolean;
    edition: string;
    catalogVersion: string;
    family: string;
    audience: Audience;
    from: string;
    through: string;
    expiresMs: number;
    picks: readonly Pick[];
  }>;
}>;
export type ExhibitionState = Readonly<{
  family: string;
  audience: Audience;
  version: number;
  // Las reservas de posición las administra una persona. Cualquier edición incrementa la versión.
  pinned: readonly Readonly<{position: number; sku: string}>[];
}>;
type Slot = Readonly<{sku: string; by: 'units' | 'amount' | 'manual'}> | null;
type Shelf = Readonly<{
  family: string;
  audience: Audience;
  catalogVersion: string;
  armEdition: string;
  through: string;
  expiresMs: number;
  kind: 'ranking' | 'editorial';
  slots: readonly Slot[];
}>;
export type ExhibitionProposal = Shelf & Readonly<{baseVersion: number; restoreFrom: number | null}>;
export type ApprovedExhibition = Shelf & Readonly<{
  version: number;
  approvedAtMs: number;
  restoreFrom: number | null;
}>;
export type ExhibitionDecision = Readonly<{
  actor: 'human' | 'agent';
  permitted: boolean;
  action: 'approve' | 'reject';
}>;

const validSku = (s: string) => typeof s === 'string' && /^[A-Z0-9]{7,30}$/.test(s);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const edition = (s: string) => typeof s === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(s);
const dayMs = 86400000;
function sameScope(a: {audience: Audience; family: string}, b: ExhibitionScope) {
  return a.audience === b.audience && a.family === b.family;
}

// Sin una edición de origen válida se omite el módulo. No se improvisa un ranking local.
function eligible(scope: ExhibitionScope): Set<string> | null {
  const {arm, nowMs} = scope;
  if (!positive(nowMs) || nowMs > 8640000000000000 || !edition(scope.catalogVersion) ||
      !edition(scope.family) || !['guest','customer'].includes(scope.audience) ||
      arm.verified !== true || !edition(arm.edition) || !sameScope(arm,scope) ||
      arm.catalogVersion !== scope.catalogVersion || !positive(arm.expiresMs) ||
      !positive(scope.catalogExpiresMs) || nowMs >= Math.min(arm.expiresMs,scope.catalogExpiresMs)) return null;
  const day = (n: number) => new Date(nowMs - 10800000 - n * dayMs).toISOString().slice(0,10);
  if (arm.from !== day(14) || arm.through !== day(1) || arm.picks.length > 5) return null;
  const ranked = new Set<string>();
  for (const [i,p] of arm.picks.entries()) {
    if (!validSku(p.sku) || ranked.has(p.sku) || p.by !== (i < 3 ? 'units' : 'amount')) return null;
    ranked.add(p.sku);
  }
  const all = new Set<string>(), result = new Set<string>();
  for (const p of scope.products) {
    if (!validSku(p.sku) || all.has(p.sku)) return null;
    all.add(p.sku);
    if (p.family === scope.family && p.eligible === true && (p.step === 1 || p.step === 10) &&
        positive(p.available) && p.available >= p.step) result.add(p.sku);
  }
  return result;
}

function label(slots: readonly Slot[]) {
  return slots.some(s => s?.by === 'manual') ? 'editorial' : 'ranking';
}

function compatible(slots: readonly Slot[], scope: ExhibitionScope, state: ExhibitionState): boolean {
  if (slots.length !== 5) return false;
  const present = slots.filter((x): x is NonNullable<Slot> => x !== null);
  if (!present.length || present.some(x => !validSku(x.sku)) ||
      new Set(present.map(x => x.sku)).size !== present.length) return false;
  // Para reponer una edición se cotejan las posiciones fijadas y el orden vigente del ARM.
  if (state.pinned.length !== present.filter(x => x.by === 'manual').length ||
      !state.pinned.every(p => slots[p.position-1]?.by === 'manual' && slots[p.position-1]?.sku === p.sku)) return false;
  let last = -1;
  for (const slot of present) {
    if (slot.by === 'manual') continue;
    const i = scope.arm.picks.findIndex(p => p.sku === slot.sku && p.by === slot.by);
    if (i <= last) return false;
    last = i;
  }
  return true;
}

// Proponer nunca autoriza. La restauración usa únicamente un registro histórico del mismo público.
export function proposeExhibition(scope: ExhibitionScope, state: ExhibitionState,
  restore?: ApprovedExhibition): ExhibitionProposal | null {
  const ok = eligible(scope);
  if (!ok || !sameScope(state,scope) || !Number.isSafeInteger(state.version) || state.version < 0 ||
      state.version >= Number.MAX_SAFE_INTEGER || state.pinned.length > 5) return null;
  const slots: Slot[] = Array(5).fill(null);
  const seen = new Set<string>();
  for (const pin of state.pinned) {
    if (!positive(pin.position) || pin.position > 5 || slots[pin.position-1] ||
        seen.has(pin.sku) || !ok.has(pin.sku)) return null;
    slots[pin.position-1] = {sku:pin.sku, by:'manual'};
    seen.add(pin.sku);
  }
  if (restore) {
    if (!sameScope(restore, scope) || !positive(restore.version) || restore.version >= state.version ||
        !compatible(restore.slots,scope,state)) return null;
    for (const [i,p] of restore.slots.entries()) {
      if (p && !ok.has(p.sku)) return null;
      slots[i] = p ? {sku:p.sku,by:p.by} : null;
    }
  } else {
    for (const p of scope.arm.picks) {
      if (seen.has(p.sku) || !ok.has(p.sku)) continue;
      const i = slots.indexOf(null);
      if (i < 0) break;
      slots[i] = {sku:p.sku,by:p.by};
      seen.add(p.sku);
    }
  }
  if (!compatible(slots,scope,state)) return null;
  const midnight = (Math.floor((scope.nowMs-10800000)/dayMs)+1)*dayMs+10800000;
  return {family:scope.family, audience:scope.audience, through:scope.arm.through,
    kind:label(slots), slots, catalogVersion:scope.catalogVersion, armEdition:scope.arm.edition,
    baseVersion:state.version, restoreFrom:restore?.version ?? null,
    expiresMs:Math.min(midnight,scope.catalogExpiresMs,scope.arm.expiresMs)};
}

// El servidor vuelve a calcular la propuesta. Ninguna posición propuesta puede variar sin nueva revisión.
export function approveExhibition(proposal: ExhibitionProposal, decision: ExhibitionDecision,
  scope: ExhibitionScope, state: ExhibitionState, restore?: ApprovedExhibition): ApprovedExhibition | null {
  if (decision.actor !== 'human' || decision.permitted !== true || decision.action !== 'approve' ||
      proposal.baseVersion !== state.version || proposal.expiresMs <= scope.nowMs) return null;
  const renewed = proposeExhibition(scope,state,restore);
  if (!renewed || !sameScope(proposal,scope) || proposal.catalogVersion !== renewed.catalogVersion ||
      proposal.restoreFrom !== renewed.restoreFrom || proposal.through !== renewed.through ||
      proposal.armEdition !== renewed.armEdition || proposal.expiresMs !== renewed.expiresMs ||
      proposal.kind !== renewed.kind || proposal.slots.length !== renewed.slots.length ||
      !renewed.slots.every((x,i) => x ? x.sku === proposal.slots[i]?.sku && x.by === proposal.slots[i]?.by
        : proposal.slots[i] === null)) return null;
  return {version:state.version+1,approvedAtMs:scope.nowMs, family:renewed.family,audience:renewed.audience,
    kind:renewed.kind,slots:renewed.slots,catalogVersion:renewed.catalogVersion,through:renewed.through,
    armEdition:renewed.armEdition,expiresMs:renewed.expiresMs,restoreFrom:renewed.restoreFrom};
}

// Los datos para la vista no exponen métricas ni importes. No se rellenan faltantes automáticamente.
export function visibleExhibition(approved: ApprovedExhibition, scope: ExhibitionScope, state: ExhibitionState) {
  const ok = eligible(scope);
  if (!ok || !positive(approved.version) || approved.version !== state.version || !sameScope(approved,scope) ||
      !sameScope(state,scope) || approved.approvedAtMs > scope.nowMs || scope.nowMs >= approved.expiresMs ||
      approved.through !== scope.arm.through || approved.catalogVersion !== scope.catalogVersion ||
      approved.armEdition !== scope.arm.edition || !compatible(approved.slots,scope,state)) return null;
  const skus = approved.slots.map(s => s && ok.has(s.sku) ? s.sku : null);
  return skus.some(Boolean) ? {kind:label(approved.slots),skus} : null;
}
