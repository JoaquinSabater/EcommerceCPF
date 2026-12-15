import type { CartDraft } from './cartDraft';

type Fields = Record<string, unknown>;
type Article = CartDraft['articulos'][number];

const positive = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
const text = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0;
const skuCode = (s: unknown): s is string => typeof s === 'string' && /^[A-Z0-9]{7,30}$/.test(s);

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Borrador no disponible');
}

function fields(input: unknown, required: string[], exact = true): Fields {
  check(input !== null && typeof input === 'object' && !Array.isArray(input));
  check(required.every(key => Object.prototype.hasOwnProperty.call(input, key)));
  if (exact) check(Object.keys(input).length === required.length);
  return input as Fields;
}

// Comparar centavos decimales sin redondear un precio que cambió ni multiplicar
// el valor binario por 100 (por ejemplo 0.29 * 100 no da exactamente 29).
function usdCents(price: unknown): number {
  check(typeof price === 'number');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(price));
  check(match);
  const cents = Number(match[1] + (match[2] ?? '').padEnd(2, '0'));
  check(positive(cents));
  return cents;
}

// Uso en servidor. El llamador autentica la sesión y consulta el registro y el
// catálogo para esa cuenta. Nunca tomar estos tres argumentos del navegador.
// Esta función sólo prepara la revisión. No reserva mercadería ni crea pedidos.
export function resolveCartDraft(
  record: unknown, account: unknown, catalog: unknown, nowMs: number,
): CartDraft {
  try {
    const { subject, role, enabled } = fields(account, ['subject', 'role', 'enabled']);
    check(enabled === true && (role === 'cliente' || role === 'prospecto'));
    check(typeof subject === 'string' && subject.startsWith(role + ':') &&
      /^(cliente|prospecto):[a-zA-Z0-9_-]+$/.test(subject));
    const { recipient, active, expiresAtMs, items } = fields(
      record, ['recipient', 'active', 'expiresAtMs', 'items'],
    );
    check(recipient === subject && active === true && positive(nowMs) &&
      positive(expiresAtMs) && expiresAtMs > nowMs);
    check(Array.isArray(items) && items.length >= 1 && items.length <= 20);
    check(Array.isArray(catalog) && catalog.length === items.length);

    const available = new Map<string, Article>();
    for (const row of catalog) {
      const article = fields(row, [
        'enabled', 'authorized', 'currency', 'codigo_interno', 'modelo', 'item_nombre',
        'precio_venta', 'stock_real', 'item_id', 'subcategoria_id', 'de_a_10',
      ], false);
      check(article.enabled === true && article.authorized === true && article.currency === 'USD');
      const { codigo_interno, modelo, item_nombre, precio_venta, stock_real,
        item_id, subcategoria_id, de_a_10 } = article;
      check(skuCode(codigo_interno) && !available.has(codigo_interno));
      check(text(modelo) && text(item_nombre) && typeof precio_venta === 'number');
      check(positive(stock_real) && positive(item_id) && positive(subcategoria_id));
      check(de_a_10 === 0 || de_a_10 === 1);
      const photo = article.catalogPhoto;
      const image = typeof photo === 'string' && photo.length <= 250 &&
        /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?:\.(?:jpg|jpeg|webp|png))?$/i.test(photo)
        ? {foto_portada:photo} : {};
      available.set(codigo_interno, {
        ...image, codigo_interno, modelo, item_nombre, precio_venta, stock_real,
        item_id, subcategoria_id, de_a_10,
      });
    }

    const selection: CartDraft['items'][number][] = [];
    const articulos: Article[] = [];
    for (const row of items) {
      const { sku, cantidad, unitCents } = fields(row, ['sku', 'cantidad', 'unitCents']);
      check(skuCode(sku) && positive(cantidad) && cantidad <= 9999 && positive(unitCents));
      const article = available.get(sku);
      check(article && usdCents(article.precio_venta) === unitCents);
      check(cantidad <= article.stock_real && (!article.de_a_10 || cantidad % 10 === 0));
      available.delete(sku);
      selection.push({ sku, cantidad });
      articulos.push(article);
    }
    return { expiresAtMs, items: selection, articulos };
  } catch {
    // Tampoco filtrar errores internos del adaptador de datos.
    throw new Error('Borrador no disponible');
  }
}
