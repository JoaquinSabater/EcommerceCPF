import { createHash } from 'node:crypto';
import type { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { createCartReader } from './cartStore';
import type { resolveCartDraft } from './resolveCartDraft';
import type { PilotConfig } from './cartPilot';

type Reader = ReturnType<typeof createCartReader>;
type Line = { codigo_interno:string; cantidad:number; precio:number; sugerencia?:string };

export class DraftConflict extends Error {
  constructor(){ super('Revisá la propuesta antes de confirmar el pedido.'); }
}

// La app llama esta función después de BEGIN. Se aceptan ediciones y bajas
// de renglones sobre el surtido. Un modelo nuevo requiere otra revisión.
export async function checkoutDraft(
  connection: Pick<PoolConnection,'execute'>, reader:Reader, resolve:typeof resolveCartDraft,
  config:PilotConfig, clientId:number, digest:unknown, submitted:readonly Line[],
) {
  try {
    if(!config.allowCheckout || !config.allowed.has(clientId) ||
       typeof digest!=='string' || !/^[a-f0-9]{64}$/.test(digest) ||
       !Array.isArray(submitted) || !submitted.length || submitted.length>20) throw Error();
    const recipient='cliente:'+clientId;
    const entry=await reader.currentFor(digest,recipient,true);
    if (!entry || entry.record.recipient!==recipient || entry.digest!==digest || !entry.record.active) throw Error();
    const account=await reader.loadAccount(clientId);
    if(!account || account.subject!==recipient || account.role!=='cliente' || !account.enabled) throw Error();
    const quoted=new Map(entry.record.items.map(i=>[i.sku,i.unitCents]));
    const items=submitted.map(row=>{
      const sku=row.codigo_interno, unitCents=quoted.get(sku);
      if (!unitCents || row.precio !== unitCents/100 ||
          (row.sugerencia!==undefined && typeof row.sugerencia!=='string')) throw Error();
      quoted.delete(sku);
      return {sku, cantidad:row.cantidad, unitCents};
    });
    const catalog=await reader.loadCatalog(account,items.map(i=>i.sku));
    const final=resolve({...entry.record,items},account,catalog,Date.now());
    const total=items.reduce((n,l)=>n+l.cantidad*l.unitCents,0);
    if (!Number.isSafeInteger(total) || total<config.minimumCents) throw Error();

    // El asiento no se consume si el pedido falla y se revierte la transacción.
    const [result]=await connection.execute<ResultSetHeader>(
      `UPDATE carrito_wa_series SET digest=NULL, expires_at_ms=NULL, items=NULL
       WHERE recipient=? AND series_id=? AND revision=? AND digest=UNHEX(?) AND expires_at_ms>?`,
      [recipient,entry.seriesId,entry.revision,digest,Date.now()]);
    if(result.affectedRows!==1) throw Error();
    return final.items.map(({sku,cantidad},i)=>({
      codigo_interno:sku,cantidad,precio:final.articulos[i].precio_venta,
      sugerencia:submitted[i].sugerencia?.trim() || ''
    }));
  } catch { throw new DraftConflict(); }
}

type ReceiptConnection = Pick<PoolConnection,'execute'>;
export type DraftReceipt = {
  readonly armTechnical?:boolean;
  readonly repeated: boolean;
  find: (cx:ReceiptConnection) => Promise<number | null>;
  save: (cx:ReceiptConnection, orderId:number, checked:readonly Line[]) => Promise<void>;
};

// Se comparan los datos que se graban en el pedido. El orden visual y los
// campos de presentación no cambian el contenido de la confirmación.
function linesDigest(lines:readonly Line[]) {
  if (!Array.isArray(lines) || !lines.length || lines.length > 20) throw new DraftConflict();
  const used = new Set<string>();
  const canonical = lines.map(line => {
    const sku = line?.codigo_interno;
    if (typeof sku !== 'string' || !/^[A-Z0-9]{7,30}$/.test(sku) || used.has(sku) ||
        !Number.isSafeInteger(line.cantidad) || line.cantidad <= 0 || line.cantidad > 9999 ||
        !Number.isFinite(line.precio) || line.precio <= 0 ||
        (line.sugerencia !== undefined && typeof line.sugerencia !== 'string')) throw new DraftConflict();
    used.add(sku);
    const cents = Math.round(line.precio * 100);
    if (!Number.isSafeInteger(cents) || cents / 100 !== line.precio) throw new DraftConflict();
    return [sku, line.cantidad, cents, line.sugerencia?.trim() || ''] as const;
  });
  canonical.sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0);
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

// Crear un acuse por solicitud. find se ejecuta justo después de BEGIN.
// Se bloquea primero la huella de la emisión, que sobrevive al consumo de la
// revisión. La segunda transacción entonces lee el acuse ya confirmado.
export function createDraftReceipt(
  config:PilotConfig, clientId:number, digest:unknown, submitted:readonly Line[],
  readerFor:typeof createCartReader,
): DraftReceipt {
  if (!config.allowCheckout || !config.allowed.has(clientId) ||
      typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new DraftConflict();
  const requested = linesDigest(submitted), recipient = 'cliente:' + clientId;
  let repeated = false, locked:ReceiptConnection | null = null;
  return {
    get repeated() { return repeated; },
    async find(cx) {
      if (locked || repeated) throw new DraftConflict();
      const [keys] = await cx.execute<RowDataPacket[]>(
        'SELECT 1 AS present FROM carrito_wa_huellas WHERE digest = UNHEX(?) FOR UPDATE', [digest]);
      if (keys.length !== 1) throw new DraftConflict();
      const [rows] = await cx.execute<RowDataPacket[]>(
        'SELECT recipient, LOWER(HEX(lines_digest)) AS lines_digest, pedido_id FROM carrito_wa_acuses WHERE digest = UNHEX(?)',
        [digest]);
      if (!rows.length) {
        locked = cx;
        return null;
      }
      const orderId = Number(rows[0].pedido_id);
      if (rows.length !== 1 || rows[0].recipient !== recipient || rows[0].lines_digest !== requested ||
          !Number.isSafeInteger(orderId) || orderId <= 0) throw new DraftConflict();
      const account = await readerFor(cx).loadAccount(clientId);
      if (!account?.enabled || account.role !== 'cliente' || account.subject !== recipient) throw new DraftConflict();
      repeated = true;
      return orderId;
    },
    async save(cx, orderId, checked) {
      if (locked !== cx || !Number.isSafeInteger(orderId) || orderId <= 0 ||
          linesDigest(checked) !== requested) throw new DraftConflict();
      const [result] = await cx.execute<ResultSetHeader>(
        'INSERT INTO carrito_wa_acuses (digest, recipient, lines_digest, pedido_id) VALUES (UNHEX(?), ?, UNHEX(?), ?)',
        [digest, recipient, requested, orderId]);
      if (result.affectedRows !== 1) throw new DraftConflict();
      locked = null;
    },
  };
}
