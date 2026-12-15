// Adaptador de servidor para el piloto de clientes. No importa sesiones ni configura conexiones.
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { CartLinkAccount, CartLinkRepository, StoredCartLink } from './cartLink';

type Lines = StoredCartLink['record']['items'];
const positive = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0;
const sku = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9]{7,30}$/.test(v);
const series = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const digestOK = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const subject = (id: number) => 'cliente:' + id;
function clientId(v: unknown) {
  const id = typeof v === 'string' && /^cliente:[1-9][0-9]*$/.test(v) ? Number(v.slice(8)) : 0;
  return positive(id) && id !== 2223 ? id : 0;
}

function integer(v: unknown): number {
  if (typeof v === 'string' && /^\d+(?:\.0+)?$/.test(v)) v = Number(v);
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : NaN;
}

function linesOf(raw: unknown): Lines | null {
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return null; }
  }
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) return null;
  const lines = [], seen = new Set<string>();
  let cents = 0;
  for (const line of raw) {
    if (!line || typeof line !== 'object' || Array.isArray(line) || Object.keys(line).length !== 3 ||
        !sku(line.sku) || seen.has(line.sku) || !positive(line.cantidad) || line.cantidad > 9999 ||
        !positive(line.unitCents)) return null;
    cents += line.cantidad * line.unitCents;
    if (!positive(cents)) return null;
    seen.add(line.sku);
    lines.push({ sku: line.sku, cantidad: line.cantidad, unitCents: line.unitCents });
  }
  return lines;
}

const enabledClient = "c.habilitado = 1 AND c.id <> 2223 AND COALESCE(c.razon_social, '') <> 'Administrador'";

function invalidCatalog(): never { throw new Error('Selección no disponible'); }

// La tienda usa el precio base y calcula los beneficios en CartSidebar. No
// cotizar un monto final diferente hasta conciliar esas reglas en servidor.
// Las exclusiones replican itemExcluidoDePromo y esCategoriaExcluida.
function hasBenefit(row: RowDataPacket, category: number, name: string) {
  const distributor = integer(row.distribuidor);
  const promotion = integer(row.promo);
  if (![0, 1].includes(distributor) || ![0, 1].includes(promotion)) return true;
  const excluded = [18, 19, 20, 21, 22, 24, 35].includes(category) ||
    /celulares|auriculares|proyector|electr[oó]nica/i.test(name);
  return !excluded && (distributor === 1 || promotion === 1);
}

export function createCartStore(db: Pool) {
  // La baja avanza el límite de revisiones aun si nunca se emitió un enlace.
  // Sólo una revisión estrictamente posterior puede publicar tras esa baja.
  async function advance(recipient: string, seriesId: string, revision: number,
    data: { digest: string; expires: number; json: string } | null): Promise<boolean> {
    if (!clientId(recipient) || !series(seriesId) || !positive(revision)) return false;
    const cx = await db.getConnection();
    try {
      await cx.beginTransaction();
      await cx.execute(
        `INSERT INTO carrito_wa_series (recipient, series_id, revision) VALUES (?, ?, 0)
         ON DUPLICATE KEY UPDATE revision = revision`, [recipient, seriesId]);
      const [rows] = await cx.execute<RowDataPacket[]>(
        `SELECT revision FROM carrito_wa_series WHERE recipient = ? AND series_id = ? FOR UPDATE`,
        [recipient, seriesId]);
      const current = rows.length === 1 ? integer(rows[0].revision) : NaN;
      if (!(current >= 0) || revision < current || (data && (revision === current || data.expires <= Date.now()))) {
        await cx.rollback();
        // Una baja tardía ya está satisfecha si la serie superó su revisión.
        // No retirar el enlace vigente por un reintento anterior.
        return data === null && revision < current;
      }
      if (data) {
        await cx.execute('INSERT INTO carrito_wa_huellas (digest) VALUES (UNHEX(?))', [data.digest]);
      }
      const [changed] = await cx.execute<ResultSetHeader>(
        `UPDATE carrito_wa_series SET revision = ?, digest = UNHEX(?), expires_at_ms = ?, items = ?
         WHERE recipient = ? AND series_id = ? AND revision = ?`,
        [revision, data?.digest ?? null, data?.expires ?? null, data?.json ?? null, recipient, seriesId, current]);
      // Un segundo retiro de la misma revisión puede ser una escritura sin cambio.
      if (changed.affectedRows !== 1 && (data || revision !== current || changed.affectedRows !== 0)) {
        throw new Error('Revisión no guardada');
      }
      await cx.commit();
      return true;
    } catch (error) {
      await cx.rollback();
      if ((error as { code?: string })?.code === 'ER_DUP_ENTRY') return false;
      throw new Error('No se pudo guardar la revisión');
    } finally {
      cx.release();
    }
  }

  const reader = createCartReader(db);
  const repository: CartLinkRepository = {
    async publishIfNewer(entry) {
      const record = entry?.record;
      if (record?.active !== true || !digestOK(entry.digest) || !positive(record.expiresAtMs) ||
          !Array.isArray(record.items) || record.expiresAtMs <= Date.now()) return false;
      const lines = linesOf(record.items);
      if (!lines) return false;
      return advance(record.recipient, entry.seriesId, entry.revision,
        { digest: entry.digest, expires: record.expiresAtMs, json: JSON.stringify(lines) });
    },
    currentFor: reader.currentFor,
  };

  return {
    repository, loadAccount: reader.loadAccount, loadCatalog: reader.loadCatalog,
    revoke: (recipient: string, seriesId: string, revision: number) =>
      advance(recipient, seriesId, revision, null),
  };
}

// Usar una única conexión y una transacción abierta si se solicita bloqueo.
export function createCartReader(db: Pick<Pool, 'execute'>) {
  async function currentFor(digest: string, recipient: string, lock = false): Promise<StoredCartLink | null> {
    if (!clientId(recipient) || !digestOK(digest)) return null;
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT recipient, series_id, revision, LOWER(HEX(digest)) AS digest, expires_at_ms, items
       FROM carrito_wa_series WHERE digest = UNHEX(?) AND recipient = ? AND expires_at_ms > ?${lock ? " FOR UPDATE" : ""}`,
      [digest, recipient, Date.now()]);
    if (rows.length !== 1) return null;
    const row = rows[0], expiresAtMs = integer(row.expires_at_ms), revision = integer(row.revision);
    if (row.recipient !== recipient || row.digest !== digest || !series(row.series_id) ||
        !positive(revision) || !positive(expiresAtMs) || expiresAtMs <= Date.now()) return null;
    const items = linesOf(row.items);
    return items ? { seriesId: row.series_id, revision, digest,
      record: { recipient, active: true, expiresAtMs, items } } : null;
  }

  async function loadAccount(id: number): Promise<CartLinkAccount | null> {
    if (!positive(id) || id === 2223) return null;
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT c.id FROM clientes c WHERE c.id = ? AND ${enabledClient}`, [id]);
    return rows.length === 1 && integer(rows[0].id) === id
      ? { subject: subject(id), role: 'cliente', enabled: true } : null;
  }

  async function readRows(account: CartLinkAccount, skus: readonly string[], publicOnly: boolean, includeEmpty: boolean) {
    const target = clientId(account?.subject);
    if (!target || account?.role !== 'cliente' || account.enabled !== true ||
        !Array.isArray(skus) || !skus.length || skus.length > 20 || !skus.every(sku) ||
        new Set(skus).size !== skus.length) return invalidCatalog();
    const requested = [...skus];
    // El piloto invitado opera exclusivamente con Accesorios. Los enlaces previos
    // conservan su catálogo y sus condiciones de cuenta.
    const variant = publicOnly ? 'm.id AS marca_id, m.nombre AS marca_nombre, s.nombre AS subcategoria_nombre,' : '';
    const taxonomy = publicOnly ? `JOIN marcas m ON m.id = a.marca_id
       JOIN subcategorias s ON s.id = i.subcategoria_id
       JOIN categorias_principales cp ON cp.id = s.categoria_principal_id AND cp.id = 1` : '';
    const [rows] = await db.execute<RowDataPacket[]>(
      `SELECT a.codigo_interno, i.id AS item_id, i.nombre AS item_nombre, i.subcategoria_id, ${variant}
              a.modelo, a.precio_venta, COALESCE(i.de_a_10, 0) AS de_a_10,
              calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno) AS stock_real,
              (SELECT COALESCE(NULLIF(TRIM(pic.foto_portada), ''), TRIM(pic.foto1_url))
                 FROM item_detalle pic WHERE pic.item_id = i.id LIMIT 1) AS catalog_photo,
              c.Distribuidor AS distribuidor,
              EXISTS(SELECT 1 FROM promociones p WHERE p.activa = 1
                     AND CURDATE() BETWEEN p.fecha_inicio AND p.fecha_fin AND p.descuento_percent > 0
                     AND p.max_pedidos_por_cliente > COALESCE(ca.promocion_pedidos_count, 0)) AS promo
       FROM articulos a JOIN items i ON i.id = a.item_id
       ${taxonomy}
       JOIN clientes c ON c.id = ?
       LEFT JOIN clientes_auth ca ON ca.cliente_id = c.id
       WHERE ${enabledClient} AND i.disponible = 1 AND a.ubicacion <> 'SIN STOCK'
         AND a.es_pesificado = 0 AND a.precio_venta > 0
         ${publicOnly ? 'AND (SELECT COUNT(*) FROM item_detalle d WHERE d.item_id = i.id) <= 1' : ''}
         AND (${publicOnly ? '0' : 'c.contenidoEspecial'} = 1 OR NOT EXISTS (
           SELECT 1 FROM item_detalle d WHERE d.item_id = i.id AND COALESCE(d.contenido_especial, 0) <> 0))
         AND a.codigo_interno IN (${requested.map(() => '?').join(',')})
       ${includeEmpty ? '' : 'HAVING stock_real > 0'}`, [target, ...requested]);
    return {rows, requested};
  }

  async function loadCatalog(account: CartLinkAccount, skus: readonly string[], publicOnly = false) {
    const {rows, requested}=await readRows(account,skus,publicOnly,false);
    if (rows.length !== requested.length) return invalidCatalog();
    const remaining = new Set(requested);
    const catalog = rows.map(row => {
      if (!remaining.delete(row.codigo_interno)) return invalidCatalog();
      return projectArticle(row,publicOnly,false) ?? invalidCatalog();
    });
    // IN no preserva el orden de la selección. La verificación anterior
    // asegura que hay exactamente una ficha por cada código solicitado.
    const byCode = new Map(catalog.map(article => [article.codigo_interno, article]));
    return requested.map(code => byCode.get(code)!);
  }

  // Para la revisión previa interesa identificar todas las líneas a resolver. No
  // aceptar como vendible una fila ausente, repetida o con reglas no aplicables.
  // El cierre mantiene su consulta estricta, incluido HAVING stock_real > 0.
  async function publicStatus(account: CartLinkAccount, skus: readonly string[]) {
    const {rows,requested}=await readRows(account,skus,true,true);
    const indexed=new Map<string,RowDataPacket|null>();
    for(const row of rows) {
      const key=row.codigo_interno;
      indexed.set(key,indexed.has(key)?null:row);
    }
    return requested.map(code=>{
      const row=indexed.get(code);
      return row ? projectArticle(row,true,true) : null;
    });
  }

  function projectArticle(row: RowDataPacket, publicOnly:boolean, includeEmpty:boolean) {
      const item_id = integer(row.item_id), subcategoria_id = integer(row.subcategoria_id);
      const stock_real = integer(row.stock_real), de_a_10 = integer(row.de_a_10);
      const { codigo_interno, modelo, item_nombre } = row;
      if (!sku(codigo_interno) || !positive(item_id) || !positive(subcategoria_id) ||
          !['string', 'number'].includes(typeof row.precio_venta) ||
          !(includeEmpty ? Number.isSafeInteger(stock_real) : positive(stock_real)) || ![0, 1].includes(de_a_10) ||
          typeof modelo !== 'string' || !modelo.trim() || typeof item_nombre !== 'string' || !item_nombre.trim() ||
          hasBenefit(row, subcategoria_id, item_nombre)) return null;
      const match = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(row.precio_venta));
      if (!match) return null;
      const cents = Number(match[1] + (match[2] || '').padEnd(2, '0'));
      if (!positive(cents) || Math.round((cents / 100) * 100) !== cents) return null;
      const photo = row.catalog_photo;
      const image = typeof photo === 'string' && photo.length <= 250 &&
        /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?:\.(?:jpg|jpeg|webp|png))?$/i.test(photo)
        ? {catalogPhoto:photo} : {};
      const guestFields = publicOnly ? {
        marca_nombre: row.marca_nombre as unknown, marca_id: integer(row.marca_id),
        subcategoria_nombre: row.subcategoria_nombre as unknown
      } : {};
      return { ...image, ...guestFields, enabled: true, authorized: true, currency: 'USD' as const, codigo_interno, modelo,
        item_nombre, precio_venta: cents / 100, stock_real, item_id, subcategoria_id,
        de_a_10: de_a_10 as 0 | 1 };
  }

  return { currentFor, loadAccount, loadCatalog, publicStatus };
}
