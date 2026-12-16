'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {conciliar} = require('./conciliar.cjs');

// Muestra equivalente al pedido de 20 protectores. Sin servicios ni datos de clientes.
function caso(tecnico = true, canal = 'whatsapp', id = 10) {
  const cliente = 37, vendedor = tecnico ? 901 : 1, operacion = 'ensayo-' + id;
  const items = Array.from({length:20}, (_, i) => ({
    sku:'PROTEC' + String(i + 1).padStart(2, '0'),
    cantidad:i === 0 ? 5 : i === 19 ? 6 : 4,
    unitCents:i === 0 ? 200 : 250
  }));
  return {
    esperado:{operacion, cliente, vendedor, tecnico, canal, items},
    revision:{canConfirm:true, minimumCents:0, totalCents:20500, lines:items.map(l => ({
      sku:l.sku, cantidad:l.cantidad, cents:l.unitCents, subtotal:l.cantidad*l.unitCents, step:1
    }))},
    respuestas:[{orderId:id, repeated:false}, {orderId:id, repeated:true}, {orderId:id, recovered:true}],
    evidencia:{
      controlesDeCierre:{sesion:true, identidad:true, vigencia:true, precios:true, stock:true,
        condiciones:true, enlace:canal === 'whatsapp', cuitCRM:canal === 'whatsapp'},
      preliminares:[{id, cliente, vendedor, prospecto:null, items:structuredClone(items).reverse()}],
      acuses:[{operacion, cliente, pedido:id, contenidoCoincide:true}],
      vendedorFinal:vendedor, nuevasAltas:0, nuevasCaptaciones:0, nuevosAcusesDeAlta:0,
      definitivosTienda:0, enBandejaProspectos:false, comisionesArm:0, ventasHumanasArm:0,
      avisos:['cliente', tecnico ? 'ventas' : 'vendedor'].map(rol => ({
        rol, pedido:id, destinoVerificado:true, entrega:operacion + '-' + rol
      }))
    }
  };
}

for (const canal of ['web','whatsapp']) for (const tecnico of [false,true]) {
  test(canal + ' · ' + (tecnico ? 'ARM' : 'humano') + ' · dos recompras, una respuesta perdida', () => {
    const a = caso(tecnico, canal), b = caso(tecnico, canal, 11);
    b.respuestas.shift();
    assert.deepEqual(conciliar([a,b]), Array(2).fill({codigos:20, unidades:83, centavosUSD:20500}));
  });
}

for (const dato of ['sesion','identidad','vigencia','precios','stock','condiciones','enlace','cuitCRM']) {
  test('requiere evidencia al cierre · ' + dato, () => {
    const c = caso();
    delete c.evidencia.controlesDeCierre[dato];
    assert.throws(() => conciliar([c]), /CONTROLES/);
  });
}

for (const [cambio, alterar, motivo] of [
  ['revisión no autorizada', c => c.revision.canConfirm = false, /REVISION/],
  ['total inconsistente', c => c.revision.totalCents++, /REVISION/],
  ['mínimo incumplido', c => c.revision.minimumCents = 20501, /REVISION/],
  ['precio cambiado', c => c.revision.lines[0].cents++, /PRECIO_O_MULTIPLO/],
  ['múltiplo incorrecto', c => c.revision.lines[1].step = 10, /PRECIO_O_MULTIPLO/],
  ['SKU duplicado', c => c.revision.lines[1] = c.revision.lines[2], /SKU/],
  ['mismo total pero cantidades de dos SKU cruzadas', c => {
    c.evidencia.preliminares[0].items[0].cantidad--;
    c.evidencia.preliminares[0].items[1].cantidad++;
  }, /RENGLON/],
  ['otra cuenta', c => c.evidencia.preliminares[0].cliente++, /CARTERA/],
  ['traspaso de cartera', c => c.evidencia.vendedorFinal = 1, /CARTERA/],
  ['otro vendedor en pedido', c => c.evidencia.preliminares[0].vendedor = 1, /CARTERA/],
  ['prospecto en recompra', c => c.evidencia.preliminares[0].prospecto = 1, /CARTERA/],
  ['doble cierre', c => c.evidencia.preliminares.push(c.evidencia.preliminares[0]), /CIERRE_UNICO/],
  ['acuse ausente', c => c.evidencia.acuses.pop(), /CIERRE_UNICO/],
  ['acuse de otra operación', c => c.evidencia.acuses[0].operacion += 'x', /ACUSE/],
  ['contenido diferente', c => c.evidencia.acuses[0].contenidoCoincide = false, /ACUSE/],
  ['sin respuesta recuperada', c => c.respuestas = [], /SIN_RESPUESTAS/],
  ['reintento crea otro pedido', c => c.respuestas[1].orderId++, /RESPUESTA/],
  ['doble alta del mismo pedido', c => c.respuestas[1].repeated = false, /REINTENTO/],
  ['doble aviso interno', c => c.evidencia.avisos.push(c.evidencia.avisos[1]), /AVISO/],
  ['falta aviso al cliente', c => c.evidencia.avisos.shift(), /FALTA_AVISO/],
  ['aviso al vendedor técnico', c => c.evidencia.avisos[1].rol = 'vendedor', /AVISO/],
  ['destino sin cotejar', c => c.evidencia.avisos[0].destinoVerificado = false, /AVISO/],
  ['queda en bandeja', c => c.evidencia.enBandejaProspectos = true, /BANDEJA/],
  ['otra captación', c => c.evidencia.nuevasCaptaciones++, /EFECTOS/],
  ['acuse de alta alterado', c => c.evidencia.nuevosAcusesDeAlta++, /EFECTOS/],
  ['definitivo generado por tienda', c => c.evidencia.definitivosTienda++, /EFECTOS/],
  ['comisión ARM', c => c.evidencia.comisionesArm++, /ATRIBUCION/],
  ['venta humana atribuida al ARM', c => c.evidencia.ventasHumanasArm++, /ATRIBUCION/]
]) {
  test('rechaza ' + cambio, () => {
    const c = caso();
    alterar(c);
    assert.throws(() => conciliar([c]), motivo);
  });
}

test('dos recompras no comparten acuse, operación, preliminar ni identificador de entrega', () => {
  const a = caso(), b = caso(true, 'web', 11);
  assert.throws(() => conciliar([a,a]), /OPERACION_REPETIDA/);
  assert.throws(() => conciliar([a,{...a, esperado:{...a.esperado, operacion:'otra'}}]), /PEDIDO_REUTILIZADO/);
  b.evidencia.avisos[1].entrega = a.evidencia.avisos[0].entrega;
  assert.throws(() => conciliar([a,b]), /ENTREGA/);
});

const {verificarLote}=require('./lote167.cjs');
function muestra167(valor){
  return [false,true].flatMap(tecnico=>['web','whatsapp'].map((canal,i)=>{
    const c=caso(tecnico,canal,10+2*Number(tecnico)+i);
    if(tecnico){
      c.esperado.cliente=c.evidencia.preliminares[0].cliente=c.evidencia.acuses[0].cliente=38;
      Object.assign(c.evidencia,{informesAntes:valor,informesDespues:valor});
    }
    return c;
  }));
}
for(const informe of [0,1])test('1.6.7 · cuatro recompras sin cambiar el indicador '+informe,()=>{
  assert.deepEqual(verificarLote(muestra167(informe)),{preliminares:4,acuses:4,avisos:8,informe});
});
for(const [nombre,cambio,motivo] of [
  ['cambio de informes',c=>c[2].evidencia.informesDespues=1,/CAMBIO_INFORMES/],
  ['dato sin verificar',c=>delete c[3].evidencia.informesAntes,/CAMBIO_INFORMES/],
  ['falta un canal',c=>c[3].esperado.canal='web',/CANAL_REPETIDO/],
  ['comisión del técnico',c=>c[3].evidencia.comisionesArm=1,/ATRIBUCION/],
  ['venta digital como humana',c=>c[2].evidencia.ventasHumanasArm=1,/ATRIBUCION/],
  ['dos cuentas ARM',c=>c[3].esperado.cliente=c[3].evidencia.preliminares[0].cliente=c[3].evidencia.acuses[0].cliente=39,/IDENTIDAD_ARM/],
  ['mismo cliente con dos vendedores',c=>c[0].esperado.cliente=c[0].evidencia.preliminares[0].cliente=c[0].evidencia.acuses[0].cliente=38,/CAMBIO_TITULAR/]
])test('1.6.7 · retener la corrida por '+nombre,()=>{
  const datos=muestra167(0);
  cambio(datos);
  assert.throws(()=>verificarLote(datos),motivo);
});
