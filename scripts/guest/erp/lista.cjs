'use strict';
// 1.4.0-rc.4 · 15/12/2026 · Tecnología · Puente de ensayo para la publicación ARM.
// No consulta n8n, SharePoint ni la red. El único escritor debe ser el importador.
const {createHash} = require('node:crypto');
const MAX_BYTES = 16 * 1024 * 1024;
const VERSION = /^[1-9]\d{1,8}\.0$/;
const hash = x => createHash('sha256').update(x).digest('hex');
const formatoHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const entero = Number.isSafeInteger;
const familias = new Set(['Cables +','Popsockets +','Gadgets','Vidrios','Silicona','MagSafe','Diseño','Transparentes','Lisas','Flip Wallet']);
const cabecera = 'archivo,estado,version,fecha,etag,mod,sha256,shaFilas,filasJson,comprobada,cantidad,control,motivo';

function exigir(valido) {
  if (!valido) throw Error('Formato de publicación incorrecto');
}

// CSV de la tabla ARM. No partir por comas la etiqueta ni el JSON entrecomillado.
function desdeCSV(texto) {
  const filas = [];
  let pos = 0;
  while (pos < texto.length) {
    exigir(filas.length < 2);
    const columnas = [];
    for (;;) {
      exigir(columnas.length < 15);
      if (texto[pos] === '"') {
        const inicio = ++pos;
        while (pos < texto.length) {
          if (texto[pos] !== '"') pos++;
          else if (texto[pos + 1] === '"') pos += 2;
          else break;
        }
        exigir(texto[pos] === '"');
        columnas.push(texto.slice(inicio, pos++).replace(/""/g, '"'));
      } else {
        const inicio = pos;
        while (pos < texto.length && !/[",\r\n]/.test(texto[pos])) pos++;
        columnas.push(texto.slice(inicio, pos));
      }
      if (texto[pos] !== ',') break;
      pos++;
    }
    filas.push(columnas);
    if (pos < texto.length) {
      if (texto[pos] === '\r') pos++;
      exigir(texto[pos++] === '\n');
    }
  }
  const [nombres, valores] = filas;
  exigir(valores && nombres.length === valores.length);
  const esperados = cabecera.split(',');
  exigir(esperados.every((n, i) => nombres[i] === n));
  const extras = nombres.slice(esperados.length);
  exigir(extras.every(n => n === 'vence' || n === 'venceEn') && new Set(extras).size === extras.length);
  const fila = Object.fromEntries(nombres.map((k, i) => [k, valores[i]]));
  for (const k of ['cantidad', 'comprobada', ...extras]) {
    exigir(/^(?:0|[1-9]\d*)$/.test(fila[k]));
    fila[k] = Number(fila[k]);
  }
  return fila;
}

function unica(input) {
  if (typeof input === 'string') {
    exigir(Buffer.byteLength(input) <= MAX_BYTES);
    const texto = input.replace(/^\uFEFF/, '');
    input = /^\s*[\[{]/.test(texto) ? JSON.parse(texto) : desdeCSV(texto);
  }
  if (Array.isArray(input)) {
    exigir(input.length === 1);
    input = input[0];
  }
  exigir(input && typeof input === 'object' && !input.error);
  if (Object.hasOwn(input, 'json')) {
    exigir(!Object.hasOwn(input, 'estado') && !Object.hasOwn(input, 'archivo'));
    input = input.json;
  }
  exigir(input && typeof input === 'object' && !Array.isArray(input) && !input.error);
  return input;
}

// Mismas restricciones de rótulos que el lector ARM 1.24.0.
function etiquetaSeguraARM(fila) {
  if (!fila || typeof fila.articulo !== 'string' || !fila.articulo.trim()) return false;
  for (const campo of ['articulo', 'marca', 'modelo']) {
    const valor = fila[campo];
    if (valor == null) continue;
    if (typeof valor !== 'string' || valor.length > 300) return false;
    const s = valor.normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Sc}%‰{}<>@]|(?:https?\s*:|www\s*\.|wa\.me\/)/u.test(s)) return false;
    const q = s.replace(/×/g,'x').replace(/[^a-z0-9]+/g, ' ').trim();
    // No separar fragmentos de SKU ni confundir USB-C, 20 W, 0,33 mm, 2.1 A o Silky 2.0 con un importe.
    if (/(?:^|[^a-z])(?:u *s *d|u *s *s|a *r *s|eur|usdt|dolares?|pesos?|euros?)(?![a-z])/.test(q)) return false;
    if (/(?:^|[^a-z0-9.,])\d{1,9}[.,]\d{2}(?![a-z0-9.,]|\s*(?:mm|cm|m|km|g|kg|w|a|ma|mah|v|hz|ghz|gb|tb|pulgadas?|["″]))/.test(s)) return false;
    if (/\b(?:precio\w*|costo\w*|cotiz\w*|importe\w*|pvp|iva|arancel\w*|por ciento|porciento|promo\w*|ofertas?|liquidacion\w*|descuent\w*|desctos?|desc|dctos?|dtos?|off|ahorr\w*|solo hoy|por tiempo limitado|rebaja\w*|bonific\w*|gratis|gratuit\w*|sin cargo|regalo\w*|cashback)\b/.test(q)) return false;
    if (/(?:^| )\d{1,2} *(?:x|por) *\d{1,2}(?=$| )(?! *(?:mm|cm|m|pulgadas?|px)\b)/.test(q)) return false;
    if (/(?:^|[^a-z])(?:cuotas?|creditos?|financia\w*|interes(?:es)?|pago\w*|paga\w*|abonar|efectivo|contado|transferencia\w*|cuenta corriente|cheques?|a plazo|envios?|despach\w*|entregas?|fletes?|reservas?|garantiz\w*|sin stock|stock disponible|r original|replica original)\b/.test(q)) return false;
    if (/\ba \d+ dias\b|\b(?:sale|vale|cuesta|desde|valor|total|solo|ahora|antes|por unidad|cada uno|cada una) \d|\b\d+ *(?:off|por ciento|dias de plazo|sin interes|dias para pagar)\b/.test(q)) return false;
  }
  return true;
}

function validar(f, archivo, ahora) {
  if (f.estado !== 'activa') return 'BLOQUEADA';
  if ((Object.hasOwn(f, 'id') && f.id !== 1) || (Object.hasOwn(f, 'control') && !formatoHash(f.control))) return 'CABECERA';
  if (typeof archivo !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(archivo) || archivo !== f.archivo) return 'ARCHIVO';
  if (typeof f.version !== 'string' || !VERSION.test(f.version) || Number(f.version) < 11) return 'VERSION';
  if (typeof f.etag !== 'string' || !f.etag.trim() || f.etag.length > 256 || /[\x00-\x1f\x7f]/.test(f.etag)) return 'ETIQUETA';
  if (!entero(f.comprobada) || f.comprobada > ahora || ahora - f.comprobada >= 7200000) return 'CADUCADA';
  for (const k of ['vence', 'venceEn']) {
    if (Object.hasOwn(f, k) && (!entero(f[k]) || f[k] <= ahora)) return 'VENCIDA';
  }
  const mod = Date.parse(f.mod);
  if (typeof f.mod !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(f.mod) ||
      !Number.isFinite(mod) || new Date(mod).toISOString().slice(0, 19) !== f.mod.slice(0, 19) ||
      mod < Date.parse('2026-12-13T09:40:19Z') || mod > f.comprobada) return 'MODIFICACION';
  if (typeof f.fecha !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(f.fecha) ||
      !Number.isFinite(Date.parse(f.fecha)) || new Date(f.fecha).toISOString().slice(0, 10) !== f.fecha ||
      f.fecha < '2026-12-12' || f.fecha > new Date(mod - 10800000).toISOString().slice(0, 10)) return 'FECHA';
  if (!formatoHash(f.sha256) || !formatoHash(f.shaFilas) || typeof f.filasJson !== 'string' ||
      Buffer.byteLength(f.filasJson) > 4194304 || !entero(f.cantidad) || f.cantidad < 1 ||
      f.cantidad > 10000 || hash(f.filasJson) !== f.shaFilas) return 'HUELLA';
  const filas = JSON.parse(f.filasJson);
  if (!Array.isArray(filas) || filas.length !== f.cantidad || JSON.stringify(filas) !== f.filasJson) return 'FILAS';
  const usadas = new Set(), vistos = new Set();
  for (const p of filas) {
    if (!p || Object.keys(p).sort().join(',') !== 'articulo,centavos,familia,marca,minimo,modelo,sku' ||
        typeof p.sku !== 'string' || !/^[A-Z0-9]{7,30}$/.test(p.sku) || vistos.has(p.sku) ||
        !familias.has(p.familia) || !etiquetaSeguraARM(p) || ![p.marca, p.modelo].every(x => x === null || x.trim()) ||
        !entero(p.centavos) || p.centavos < 1 || p.centavos > 2147483647 || ![1,10].includes(p.minimo)) return 'REFERENCIA';
    usadas.add(p.familia);
    vistos.add(p.sku);
  }
  return usadas.size === familias.size ? null : 'FAMILIAS';
}

function comparar(a, f) {
  if (a.retenida_en !== null && (!entero(Number(a.retenida_en)) || f.comprobada <= Number(a.retenida_en))) return 'RETENIDA';
  if (a.archivo === null && a.version === null && a.comprobada === null && a.estado === 'retenida') return null;
  if (a.archivo !== f.archivo || !VERSION.test(a.version) || !formatoHash(a.shaFilas) ||
      !entero(Number(a.comprobada)) || !['activa', 'retenida'].includes(a.estado)) return 'ANTERIOR';
  if (Number(f.version) < Number(a.version) || f.comprobada < Number(a.comprobada)) return 'RETROCESO';
  if (f.version === a.version && f.shaFilas !== a.shaFilas) return 'CONFLICTO';
  if (f.comprobada === Number(a.comprobada)) {
    if (a.estado !== 'activa' || f.version !== a.version || ['vence','venceEn'].some(k =>
      (f[k] ?? null) !== (a[k] === null ? null : Number(a[k])))) return 'REPETIDA';
  }
  return null;
}

// Requiere una conexión dedicada, nunca un pool ni una transacción del checkout.
async function publicar(cx, input, archivo) {
  const [[db]] = await cx.execute('SELECT DATABASE() AS base, @@global.skip_networking AS sin_red');
  if (!db || Number(db.sin_red) !== 1 || !/^(?:cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(db.base)) {
    throw Error('Se requiere MySQL aislado de ensayo');
  }
  await cx.beginTransaction();
  try {
    const [rows] = await cx.execute(
      'SELECT archivo, estado, version, comprobada, shaFilas, vence, venceEn, retenida_en FROM carrito_invitado_publicacion WHERE id=1 FOR UPDATE'
    );
    if (rows.length !== 1) throw Error('Falta cabecera de publicación');
    let f, motivo;
    try {
      f = unica(input);
      motivo = validar(f, archivo, Date.now()) || comparar(rows[0], f);
    } catch {
      motivo = 'FORMATO';
    }

    // Una entrada bloqueada o inconsistente requiere COMMIT de la suspensión.
    // Conservar el último corte admitido y separar la hora de bloqueo del sello
    // de origen. Tras un bloqueo, incluso inicial, exigir nueva comprobación.
    if (motivo) {
      await cx.execute("UPDATE carrito_invitado_publicacion SET estado='retenida', filasJson=NULL, retenida_en=? WHERE id=1",
        [Math.max(Date.now(), Number(rows[0].retenida_en ?? 0))]);
    } else {
      await cx.execute(
        "UPDATE carrito_invitado_publicacion SET estado='activa', retenida_en=NULL, archivo=?, version=?, comprobada=?, cantidad=?, shaFilas=?, filasJson=?, vence=?, venceEn=? WHERE id=1",
        [f.archivo, f.version, f.comprobada, f.cantidad, f.shaFilas, f.filasJson, f.vence ?? null, f.venceEn ?? null]
      );
    }
    await cx.commit();
    return motivo ? {estado:'retenida', motivo} : {estado:'activa', motivo:'VERIFICADA'};
  } catch {
    await cx.rollback().catch(() => {});
    throw Error('No se pudo confirmar la publicación en el ensayo');
  }
}
module.exports = {publicar};

async function leerEntrada() {
  const partes = [];
  let total = 0;
  try {
    for await (const parte of process.stdin) {
      total += parte.length;
      if (total > MAX_BYTES) return null;
      partes.push(parte);
    }
    return new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(partes));
  } catch {
    return null;
  }
}

async function importar() {
  const {local} = require('./instalar.cjs');
  const archivo = process.env.GUEST_LIST_FILE_ID;
  if (process.stdin.isTTY || process.argv.length !== 2 || !archivo) throw Error('Falta configuración de ensayo');
  const input = await leerEntrada();
  const cx = await local();
  try {
    const resultado = await publicar(cx, input, archivo);
    console.log(JSON.stringify(resultado));
    if (resultado.estado !== 'activa') process.exitCode = 2;
  } finally {
    await cx.end();
  }
}

if (require.main === module) importar().catch(() => {
  console.error('Importación sin verificar. Suspendé el ensayo y revisá configuración, socket y base local.');
  process.exitCode = 1;
});
