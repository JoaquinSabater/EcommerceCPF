'use strict';
// 1.5.7 · Compara dos exportaciones sintéticas. Sin servicios ni cálculo de incentivos.
const fs = require('node:fs');
const {isDeepStrictEqual: iguales} = require('node:util');
const canales = ['humano','digital','pendiente'];
const indicadores = ['cantidad','pedidos','despachos','devoluciones','neto','cobros'];
const entero = Number.isSafeInteger;
const positivo = n => entero(n) && n>0;
const codigo = v => typeof v==='string' && /^[A-Z][0-9]{1,8}$/.test(v);
function exigir(ok,motivo){ if(!ok) throw Error(motivo) }
function campos(obj,lista) {
  exigir(obj && typeof obj==='object' && !Array.isArray(obj) &&
    iguales(Object.keys(obj).sort(),lista.split(' ').sort()),'campos faltantes o inesperados');
}
function indice(filas,lista,clave='id') {
  exigir(Array.isArray(filas) && filas.length>0,'muestra vacía o incompleta');
  const mapa = new Map();
  for(const f of filas) {
    campos(f,lista);
    exigir(codigo(f[clave]) && !mapa.has(f[clave]),'identificador inválido o duplicado');
    mapa.set(f[clave],f);
  }
  return mapa;
}
function sumar(t,k,n) {
  t[k]+=n;
  exigir(entero(t[k]),'importe fuera de rango');
}
const nuevo = () => Object.fromEntries(indicadores.map(k=>[k,0]));
function resumen(fila) {
  return Object.fromEntries(indicadores.map(k=>[k,fila[k]]));
}
function revisar(x) {
  const fuentes='operaciones pases movimientos pagos comisiones indicadores cartera ranking';
  campos(x,'version sintetico corte tecnico recuento '+fuentes+' totales');
  exigir(x.version===1 && x.sintetico===true && codigo(x.corte) && codigo(x.tecnico),'cabecera incompatible');
  campos(x.recuento,fuentes);
  for(const fuente of fuentes.split(' ')) exigir(positivo(x.recuento[fuente]) && Array.isArray(x[fuente]) &&
    x[fuente].length===x.recuento[fuente],'muestra incompleta en '+fuente);
  const personas = indice(x.indicadores,'vendedor cupo variable '+indicadores.join(' '),'vendedor');
  const humano = id => id!==x.tecnico && personas.has(id);
  exigir(!personas.has(x.tecnico) && personas.size>=2,'padrón humano inválido o insuficiente');
  const ranking = indice(x.ranking,'vendedor puesto','vendedor');
  exigir(ranking.size===personas.size && [...ranking.values()].every(f=>humano(f.vendedor)&&positivo(f.puesto)),
    'ranking ajeno al padrón o incompleto');
  const cartera = indice(x.cartera,'cuenta vendedor','cuenta');
  for(const f of cartera.values()) exigir(humano(f.vendedor),'cartera con responsable inválido');
  const referencias = indice(x.operaciones,'id cuenta orden canal vendedor importe');
  const pases = indice(x.pases,'id cuenta orden vendedor');
  const movimientos = indice(x.movimientos,'id orden operacion clase importe pago canal vendedor');
  const pagos = indice(x.pagos,'id importe');
  const comisiones = indice(x.comisiones,'id operacion concepto vendedor importe');
  const global = {empresa:nuevo(),humano:nuevo(),digital:nuevo(),pendiente:nuevo()};
  const porPersona = new Map([...personas.keys()].map(id=>[id,nuevo()]));
  const porOperacion = new Map();
  const porPago = new Map();
  const variables = new Map([...personas.keys()].map(id=>[id,{suma:0}]));
  const ordenes = new Set();
  function reservar(n) {
    exigir(positivo(n) && !ordenes.has(n),'secuencia incompleta o repetida');
    ordenes.add(n);
  }
  for(const f of pagos.values()) {
    exigir(positivo(f.importe),'total del pago inválido');
    porPago.set(f.id,{suma:0,canales:new Set(),cuentas:new Set()});
  }
  function contar(o,k,n) {
    const destinos = [global.empresa,global[o.canal],porOperacion.get(o.id)];
    if(o.canal==='humano') destinos.push(porPersona.get(o.vendedor));
    for(const t of destinos) sumar(t,k,n);
  }
  const porCuenta = new Map();
  for(const o of referencias.values()) {
    reservar(o.orden);
    exigir(codigo(o.cuenta) && canales.includes(o.canal) && positivo(o.importe),'operación inválida');
    exigir(o.canal==='humano'?humano(o.vendedor):o.vendedor===null,'atribución ajena al canal');
    porOperacion.set(o.id,nuevo());
    contar(o,'cantidad',1);
    contar(o,'pedidos',o.importe);
    if(!porCuenta.has(o.cuenta)) porCuenta.set(o.cuenta,[]);
    porCuenta.get(o.cuenta).push(o);
  }
  for(const canal of canales) exigir(global[canal].cantidad>0,'falta un canal del escenario');
  const pasesVistos = new Set();
  let haySecuencia=false;
  for(const p of pases.values()) {
    reservar(p.orden);
    exigir(humano(p.vendedor) && !pasesVistos.has(p.cuenta) && cartera.get(p.cuenta)?.vendedor===p.vendedor,
      'pase incompatible con la cartera');
    pasesVistos.add(p.cuenta);
    const ops = porCuenta.get(p.cuenta)||[];
    const digital = ops.find(o=>o.canal==='digital' && o.orden<p.orden);
    exigir(digital && ops.some(o=>o.orden>p.orden && o.canal==='humano' && o.vendedor===p.vendedor),
      'falta la compra digital o la compra posterior al pase');
    const filas = x.movimientos.filter(m=>m.operacion===digital.id);
    const cobrado={suma:0};
    for(const m of filas) if(m.clase==='cobros' && m.orden<p.orden) sumar(cobrado,'suma',m.importe);
    exigir(cobrado.suma===digital.importe,'pase sin pago íntegro');
    haySecuencia ||= filas.some(m=>m.clase==='despachos' && m.orden<p.orden) &&
      filas.some(m=>m.clase==='despachos' && m.orden>p.orden) &&
      filas.some(m=>m.clase==='devoluciones' && m.orden>p.orden);
  }
  exigir(haySecuencia,'faltan entregas parciales o devolución tras el pase');
  for(const f of [...movimientos.values()].sort((a,b)=>a.orden-b.orden)) {
    reservar(f.orden);
    const o=referencias.get(f.operacion);
    exigir(o && f.orden>o.orden && positivo(f.importe) &&
      ['despachos','devoluciones','cobros'].includes(f.clase),'movimiento incompleto o ajeno');
    exigir(f.canal===o.canal && f.vendedor===o.vendedor,'cambió la atribución histórica de un movimiento');
    if(f.clase==='cobros') {
      const pago=porPago.get(f.pago);
      exigir(pago,'falta cabecera de pago');
      sumar(pago,'suma',f.importe);
      pago.canales.add(o.canal);
      pago.cuentas.add(o.cuenta);
    } else {
      exigir(f.pago===null,'pago fuera de contexto');
      contar(o,'neto',f.clase==='despachos'?f.importe:-f.importe);
    }
    contar(o,f.clase,f.importe);
    const t=porOperacion.get(o.id);
    exigir(t.despachos<=o.importe && t.cobros<=o.importe && t.neto>=0,'importe duplicado o inconsistente');
  }
  for(const [id,pago] of porPago) exigir(pago.suma===pagos.get(id).importe,'imputaciones no cuadran con el pago');
  // L1 representa un lote de comprobantes ficticios para probar el agregado contable.
  if(x.corte==='L1')exigir([...porPago.values()].some(p=>p.canales.has('digital') && p.canales.has('humano')),'falta un lote mixto');
  else exigir([...porPago.values()].every(p=>p.cuentas.size===1),'un cobro cruza cuentas');
  for(const c of comisiones.values()) {
    // Importes de control ya calculados en origen. No inferir beneficiarios por el dueño actual.
    const o=referencias.get(c.operacion);
    exigir(humano(c.vendedor) && codigo(c.concepto) && entero(c.importe) &&
      o?.canal==='humano','concepto fuera de la muestra de ventas humanas');
    sumar(variables.get(c.vendedor),'suma',c.importe);
  }
  for(const [id,f] of personas) {
    exigir(entero(f.cupo) && f.cupo>=0 && f.variable===variables.get(id).suma,'cupo o variable incompatible');
    exigir(iguales(resumen(f),porPersona.get(id)),'estadísticas por vendedor incompatibles');
  }
  exigir(iguales(global,x.totales),'totales generales o por canal incompatibles');
  for(const k of indicadores) {
    const control={suma:0};
    for(const canal of canales) sumar(control,'suma',global[canal][k]);
    exigir(control.suma===global.empresa[k],'diferencia por canal');
  }
  return {referencias,pases,movimientos,pagos,comisiones,personas,cartera,ranking,porOperacion};
}
function contrastar(antes,despues) {
  const a=revisar(antes), b=revisar(despues);
  exigir(antes.corte===despues.corte && antes.tecnico===despues.tecnico,'corte o identificador técnico distinto');
  const diferencias=[];
  for(const [nombre,mapa] of Object.entries(a)) {
    const claves=new Set([...mapa.keys(),...b[nombre].keys()]);
    for(const clave of claves) if(!iguales(mapa.get(clave),b[nombre].get(clave))) diferencias.push(nombre+' '+clave);
  }
  return {coincide:diferencias.length===0,diferencias,operaciones:a.referencias.size,vendedores:a.personas.size};
}
function ejemploLote() {
  const fila=(cantidad,pedidos,despachos,devoluciones,cobros)=>({cantidad,pedidos,despachos,devoluciones,neto:despachos-devoluciones,cobros});
  const op=(id,cuenta,orden,canal,vendedor,importe)=>({id,cuenta,orden,canal,vendedor,importe});
  const atribuciones={O1:['humano','V2'],O2:['digital',null],O3:['humano','V1'],O4:['pendiente',null]};
  function mov(id,orden,operacion,clase,importe,pago=null) {
    const [canal,vendedor]=atribuciones[operacion];
    return {id,orden,operacion,clase,importe,pago,canal,vendedor};
  }
  return {
    version:1,sintetico:true,corte:'L1',tecnico:'V9',
    recuento:{operaciones:4,pases:1,movimientos:9,pagos:2,comisiones:3,indicadores:2,cartera:2,ranking:2},
    operaciones:[
      op('O1','A1',1,'humano','V2',30000),op('O2','A2',2,'digital',null,20500),
      op('O3','A2',9,'humano','V1',25000),op('O4','A3',12,'pendiente',null,11000)
    ],
    pases:[{id:'T1',cuenta:'A2',orden:7,vendedor:'V1'}],
    movimientos:[
      mov('M1',3,'O1','despachos',30000),mov('M2',4,'O1','cobros',30000,'P1'),
      mov('M3',5,'O2','cobros',20500,'P1'),mov('M4',6,'O2','despachos',12000),
      mov('M5',8,'O2','despachos',8500),mov('M6',10,'O3','cobros',25000,'P2'),
      mov('M7',11,'O3','despachos',25000),mov('M8',13,'O4','despachos',11000),
      mov('M9',14,'O2','devoluciones',1000)
    ],
    pagos:[{id:'P1',importe:50500},{id:'P2',importe:25000}],
    comisiones:[
      {id:'C1',operacion:'O1',concepto:'K1',vendedor:'V2',importe:17},
      {id:'C2',operacion:'O3',concepto:'K1',vendedor:'V1',importe:23},
      {id:'C3',operacion:'O3',concepto:'K2',vendedor:'V1',importe:31}
    ],
    indicadores:[
      {vendedor:'V1',cupo:4,variable:54,...fila(1,25000,25000,0,25000)},
      {vendedor:'V2',cupo:2,variable:17,...fila(1,30000,30000,0,30000)}
    ],
    cartera:[{cuenta:'A1',vendedor:'V2'},{cuenta:'A2',vendedor:'V1'}],
    ranking:[{vendedor:'V2',puesto:1},{vendedor:'V1',puesto:2}],
    totales:{empresa:fila(4,86500,86500,1000,75500),humano:fila(2,55000,55000,0,55000),
      digital:fila(1,20500,20500,1000,20500),pendiente:fila(1,11000,11000,0,0)}
  };
}
function ejemplo(){
  const x=ejemploLote();
  x.corte='E1';
  x.pagos[0].importe=30000;
  x.pagos.push({id:'P3',importe:20500});
  x.movimientos[2].pago='P3';
  x.recuento.pagos=x.pagos.length;
  return x;
}
module.exports={ejemplo,ejemploLote,contrastar};
if(require.main===module) {
  try {
    const args=process.argv.slice(2);
    if(args.length===1 && args[0]==='--ejemplo') console.log(JSON.stringify(ejemplo(),null,2));
    else if(args.length===1 && args[0]==='--ejemplo-lote') console.log(JSON.stringify(ejemploLote(),null,2));
    else {
      exigir(args.length===2,'usar dos archivos o --ejemplo');
      const [a,b]=args.map(file=>{
        exigir(file.endsWith('.json') && fs.lstatSync(file).isFile() && fs.statSync(file).size<=1000000,'archivo no admitido');
        return fs.realpathSync(file);
      });
      exigir(a!==b,'los archivos de control y prueba deben ser distintos');
      const leer=p=>JSON.parse(fs.readFileSync(p,'utf8'));
      const r=contrastar(leer(a),leer(b));
      console.log(JSON.stringify(r));
      if(!r.coincide) process.exitCode=1;
    }
  } catch(e) {
    console.error(e.code || e instanceof SyntaxError || e instanceof TypeError ? 'No se pudo leer la muestra sintética.' : 'Muestra rechazada. '+e.message);
    process.exitCode=2;
  }
}
