'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {contrastar,ejemplo,ejemploLote}=require('./contraste.cjs');
function cambiar(modificar) {
  const control=ejemplo(), prueba=ejemplo();
  modificar(prueba);
  return contrastar(control,prueba);
}
function rechazar(modificar,patron) {
  assert.throws(()=>cambiar(modificar),patron);
}
test('Una sola primera compra digital. El pase, los dos despachos y el ajuste respetan el origen',()=>{
  const x=ejemplo();
  assert.deepEqual(x.totales.digital,{cantidad:1,pedidos:20500,despachos:20500,devoluciones:1000,neto:19500,cobros:20500});
  assert.equal(x.totales.empresa.neto,85500);
  assert.equal(x.indicadores[0].neto,25000);
  assert.equal(x.totales.empresa.cobros,75500);
  const r=cambiar(d=>{for(const k in d.recuento) d[k].reverse()});
  assert.deepEqual(r,{coincide:true,diferencias:[],operaciones:4,vendedores:2});
});
test('La simulación exige todas las fuentes y los recuentos independientes',()=>{
  const x=ejemplo();
  assert.throws(()=>contrastar({},{}));
  for(const k in x.recuento) {
    rechazar(p=>delete p[k]);
    rechazar(p=>{p[k]=[];p.recuento[k]=0});
    rechazar(p=>p[k].pop(),/incompleta/);
  }
  rechazar(p=>p.sintetico=false);
  rechazar(p=>p.corte='E2');
  rechazar(p=>p.operaciones[0].importe=205.5);
  rechazar(p=>p.comisiones[0].importe=Number.MAX_SAFE_INTEGER+1);
  rechazar(p=>p.operaciones[0].extra='dato excluido');
});
test('El registro técnico queda fuera de padrón, ranking, cupos, cartera y liquidación',()=>{
  for(const k of ['indicadores','ranking','cartera','comisiones','pases','operaciones']){
    rechazar(p=>p[k][0].vendedor=p.tecnico);
  }
  rechazar(p=>{p.indicadores.push({...p.indicadores[0],vendedor:p.tecnico,cupo:0});p.recuento.indicadores++});
  rechazar(p=>p.operaciones[1].vendedor='V1');
  rechazar(p=>p.comisiones[0].operacion='O2');
  rechazar(p=>p.comisiones[0].operacion='O4');
});
test('No permite trasladar movimientos posteriores al pase ni anticipar el pase al pago',()=>{
  for(const i of [4,8]) rechazar(p=>Object.assign(p.movimientos[i],{vendedor:'V1',canal:'humano'}),/histórica/);
  rechazar(p=>p.pases[0].orden=0);
  rechazar(p=>p.movimientos[2].orden=15,/íntegro/);
  rechazar(p=>p.movimientos[3].orden=15,/entregas parciales/);
  rechazar(p=>p.movimientos[4].importe=8501,/inconsistente/);
});
test('Los recibos de la réplica deben corresponder a una única cuenta',()=>{
  rechazar(p=>p.pagos[0].importe++,/imputaciones/);
  rechazar(p=>p.movimientos[1].pago='P8',/cabecera/);
  rechazar(p=>p.totales.empresa.cobros+=50500,/totales/);
  const x=ejemploLote();x.corte='E1';
  assert.throws(()=>contrastar(ejemplo(),x),/cruza cuentas/);
});
test('La cabecera del lote mixto sintético se coteja sin sumar dos veces',()=>{
  const p=ejemploLote();
  assert.equal(contrastar(ejemploLote(),p).coincide,true);
  p.movimientos[1].pago='P2';p.pagos[0].importe=20500;p.pagos[1].importe=55000;
  assert.throws(()=>contrastar(ejemploLote(),p),/mixto/);
});
test('Duplicados y omisiones de pendientes invalidan el contraste',()=>{
  rechazar(p=>p.movimientos[1].id=p.movimientos[2].id,/duplicado/);
  rechazar(p=>p.comisiones[0].id=p.comisiones[1].id,/duplicado/);
  rechazar(p=>p.totales.empresa.pedidos-=p.totales.pendiente.pedidos,/totales/);
  rechazar(p=>p.totales.pendiente.neto=0);
  rechazar(p=>p.indicadores[0].neto+=19500,/estadísticas/);
});
test('Diferencias compensadas entre personas y dentro del mismo vendedor se detectan por línea',()=>{
  const a=cambiar(p=>{
    p.comisiones[0].importe++;p.indicadores[1].variable++;
    p.comisiones[1].importe--;p.indicadores[0].variable--;
  });
  assert.equal(a.coincide,false);
  assert.deepEqual(a.diferencias.sort(),['comisiones C1','comisiones C2','personas V1','personas V2']);
  const b=cambiar(p=>{p.comisiones[1].importe--;p.comisiones[2].importe++});
  assert.equal(b.coincide,false);
  assert.deepEqual(b.diferencias,['comisiones C2','comisiones C3']);
});
test('Detecta redistribuciones entre despachos y cambios de cupo o ranking con totales idénticos',()=>{
  const r=cambiar(p=>{
    p.movimientos[3].importe--;p.movimientos[4].importe++;
    p.ranking[0].puesto=2;p.ranking[1].puesto=1;
    p.indicadores[0].cupo++;p.indicadores[1].cupo--;
  });
  assert.equal(r.coincide,false);
  for(const key of ['movimientos M4','movimientos M5','ranking V1','ranking V2','personas V1','personas V2'])
    assert(r.diferencias.includes(key));
});
test('La CLI emite un ejemplo reproducible y rechaza argumentos incompletos',()=>{
  const ejecutar=(...args)=>spawnSync(process.execPath,[require.resolve('./contraste.cjs'),...args],{encoding:'utf8'});
  const base=ejecutar('--ejemplo');
  assert.equal(base.status,0);
  assert.deepEqual(JSON.parse(base.stdout),ejemplo());
  assert.equal(ejecutar().status,2);
});
