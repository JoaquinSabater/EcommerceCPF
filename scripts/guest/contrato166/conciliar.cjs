'use strict';
// Carrito 1.6.6 · Verificación local posterior a una recompra en réplica.
// Los nombres son de la prueba. El conector real tiene su propio contrato.
// Usar evidencia sintética normalizada y fuentes independientes entre sí.
const exigir = (condicion, motivo) => { if (!condicion) throw new Error(motivo); };
const positivo = n => Number.isSafeInteger(n) && n > 0;

function detalle(filas) {
  exigir(Array.isArray(filas) && filas.length > 0 && filas.length <= 250, 'DETALLE');
  const lineas = new Map();
  let unidades = 0, centavos = 0;
  for (const {sku, cantidad, unitCents} of filas) {
    exigir(typeof sku === 'string' && sku.trim() === sku && sku && !lineas.has(sku), 'SKU');
    exigir(positivo(cantidad) && cantidad <= 9999 && positivo(unitCents), 'IMPORTE_O_CANTIDAD');
    unidades += cantidad;
    centavos += cantidad * unitCents;
    exigir(positivo(centavos), 'TOTAL');
    lineas.set(sku, {cantidad, unitCents});
  }
  return {lineas, unidades, centavos};
}

function comparar(aceptado, filas) {
  const visto = detalle(filas);
  exigir(visto.lineas.size === aceptado.lineas.size, 'CANTIDAD_SKU');
  for (const [sku, linea] of aceptado.lineas) {
    const actual = visto.lineas.get(sku);
    exigir(actual?.cantidad === linea.cantidad && actual.unitCents === linea.unitCents, 'RENGLON');
  }
}

function unico(conjunto, referencia, motivo) {
  exigir(typeof referencia === 'string' && referencia.trim() && referencia.trim() === referencia && !conjunto.has(referencia), motivo);
  conjunto.add(referencia);
}

// Una entrada por operación lógica, incluidas todas sus respuestas y reintentos.
// Las filas son del ensayo completo de esa operación, con sus dos canales de avisos
// consolidados. No confiar en un HTTP 200 como evidencia de persistencia.
function conciliar(casos) {
  exigir(Array.isArray(casos) && casos.length > 0, 'SIN_CASOS');
  const operaciones = new Set(), pedidos = new Set(), entregas = new Set();
  return Array.from(casos, ({esperado, revision, respuestas, evidencia}) => {
    const {operacion, cliente, vendedor, tecnico, canal, items} = esperado;
    unico(operaciones, operacion, 'OPERACION_REPETIDA');
    exigir(positivo(cliente) && positivo(vendedor) && typeof tecnico === 'boolean' &&
      ['web','whatsapp'].includes(canal), 'CONTEXTO');
    const aceptado = detalle(items);
    exigir(revision.canConfirm === true && revision.totalCents === aceptado.centavos &&
      Number.isSafeInteger(revision.minimumCents) && revision.minimumCents >= 0 &&
      revision.minimumCents <= revision.totalCents, 'REVISION');
    comparar(aceptado, revision.lines.map(l => {
      exigir([1,10].includes(l.step) && l.cantidad % l.step === 0 &&
        l.subtotal === l.cantidad * l.cents, 'PRECIO_O_MULTIPLO');
      return {sku:l.sku, cantidad:l.cantidad, unitCents:l.cents};
    }));

    // Verificaciones de la primera escritura, evaluadas en el cierre original.
    // Para recuperar el acuse se coteja la misma operación, sin volver a vender.
    const cierre = evidencia.controlesDeCierre;
    exigir(cierre?.sesion === true && cierre.identidad === true && cierre.vigencia === true &&
      cierre.precios === true && cierre.stock === true && cierre.condiciones === true &&
      (canal !== 'whatsapp' || (cierre.enlace === true && cierre.cuitCRM === true)), 'CONTROLES');
    exigir(Array.isArray(evidencia.preliminares) && evidencia.preliminares.length === 1 &&
      Array.isArray(evidencia.acuses) && evidencia.acuses.length === 1, 'CIERRE_UNICO');
    const pedido = evidencia.preliminares[0], acuse = evidencia.acuses[0];
    exigir(positivo(pedido.id) && !pedidos.has(pedido.id), 'PEDIDO_REUTILIZADO');
    pedidos.add(pedido.id);
    exigir(pedido.cliente === cliente && pedido.vendedor === vendedor &&
      evidencia.vendedorFinal === vendedor && pedido.prospecto === null, 'CARTERA');
    comparar(aceptado, pedido.items);
    exigir(acuse.operacion === operacion && acuse.cliente === cliente &&
      acuse.pedido === pedido.id && acuse.contenidoCoincide === true, 'ACUSE');

    // Una respuesta perdida se omite. La recuperación debe ser explícita y
    // referirse al mismo preliminar. Ningún reintento puede declararlo nuevo.
    exigir(Array.isArray(respuestas) && respuestas.length > 0, 'SIN_RESPUESTAS');
    for (const [i, r] of respuestas.entries()) {
      exigir(r.orderId === pedido.id && r.code === undefined, 'RESPUESTA');
      const recuperado = r.recovered === true && r.repeated === undefined;
      const repetido = r.repeated === true && r.recovered === undefined;
      const nuevo = i === 0 && r.repeated === false && r.recovered === undefined;
      exigir(recuperado || repetido || nuevo, 'REINTENTO');
    }
    exigir(evidencia.nuevasAltas === 0 && evidencia.nuevasCaptaciones === 0 &&
      evidencia.nuevosAcusesDeAlta === 0 && evidencia.definitivosTienda === 0, 'EFECTOS');
    if (canal === 'whatsapp') exigir(evidencia.enBandejaProspectos === false, 'BANDEJA');
    if (tecnico) exigir(evidencia.comisionesArm === 0 && evidencia.ventasHumanasArm === 0, 'ATRIBUCION');

    const roles = new Set(['cliente', tecnico ? 'ventas' : 'vendedor']);
    exigir(Array.isArray(evidencia.avisos), 'FALTA_AVISO');
    for (const aviso of evidencia.avisos) {
      exigir(aviso.pedido === pedido.id && roles.delete(aviso.rol) &&
        aviso.destinoVerificado === true, 'AVISO');
      unico(entregas, aviso.entrega, 'ENTREGA');
    }
    exigir(roles.size === 0, 'FALTA_AVISO');
    return {codigos:aceptado.lineas.size, unidades:aceptado.unidades, centavosUSD:aceptado.centavos};
  });
}
module.exports = {conciliar};
