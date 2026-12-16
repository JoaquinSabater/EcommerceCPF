'use strict';
// Exclusivamente en la base sin red y desechable de mysql/aislado.py.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');

module.exports=async(pool,load)=>{
  const [[srv]]=await pool.query('SELECT DATABASE() AS db, @@global.skip_networking AS offline');
  assert.match(srv.db,/^prueba_[a-f0-9]{16}$/);
  assert.equal(Number(srv.offline),1);
  assert.equal(load('@/data/mysql').db,pool);
  const query=readFileSync(join(__dirname,'medir.sql'),'utf8');
  const {quickWindow}=load('@/lib/guestQuick');
  const {from,through}=quickWindow(Date.parse('2026-12-17T02:59:59Z'));
  assert.deepEqual([from,through],['2026-12-02','2026-12-15']);
  await pool.query(`CREATE TABLE carrito_invitado_ranking_arm (
    sku VARCHAR(30), desde DATE, hasta DATE, unidades INT, centavos BIGINT,
    continuidad TINYINT, cobertura TINYINT, verificado TINYINT)`);
  await pool.query(`CREATE TABLE erp_movimientos_arm_ensayo (
    sku VARCHAR(30), movimiento BIGINT, comprador BIGINT, fecha_art DATE,
    tipo VARCHAR(16), unidades INT, centavos BIGINT, verificado TINYINT)`);
  const sums=a=>a.reduce((s,n)=>s+n,0);
  const ranking=[],detail=[];
  const each=[4,4,4,4,4],even=[400,400,400,400,400];
  function seed(sku,u=each,f=u.map(n=>n*100),extra={}){
    const pub=[sku,from,through,sums(u),sums(f),1,1,1];
    ranking.push(pub);
    const rows=u.map((n,i)=>[sku,i+1,i+1,i%2?from:through,'VENTA',n,f[i],1]);
    extra.adjust?.(rows,pub);
    detail.push(...rows);
  }
  seed('IGUALES');
  seed('UMBRAL_U1',[10,3,2,2,2,1],[400,400,400,400,200,200]);
  seed('UMBRAL_U3',[6,5,5,2,2],even);
  seed('UMBRAL_F1',each,[1000,250,250,250,250]);
  seed('UMBRAL_F3',each,[400,200,200,500,700]);
  seed('AMBAS',[2,2,6,5,5],[700,500,400,200,200]);
  seed('JUSTO_DEBAJO',[49999,15000,14999,10001,10001]);
  seed('POCOS',[5,5,5,5]);
  seed('POCAS',[4,4,4,4,3]);
  seed('NETO',each,even,{adjust(rows){
    // Un comprador con dos compras. Una devolución, una bonificación y un sexto
    // comprador que devolvió todo. Hoy y el día anterior al corte no participan.
    rows[0][5]=3;
    rows[0][6]=350;
    rows.push(['NETO',6,1,from,'VENTA',2,200,1],
      ['NETO',7,1,through,'AJUSTE',-1,-100,1],['NETO',8,1,through,'AJUSTE',0,-50,1],
      ['NETO',9,6,from,'VENTA',1,100,1],['NETO',10,6,through,'AJUSTE',-1,-100,1],
      ['NETO',11,7,through,'ANULADA',50,5000,1],['NETO',12,8,'2026-12-01','VENTA',50,5000,1],
      ['NETO',13,9,'2026-12-16','VENTA',50,5000,1]);
  }});
  for(const [sku,adjust] of Object.entries({
    FALTA_ID:rows=>rows[0][2]=null,
    SIN_FECHA:rows=>rows[0][3]=null,
    SIN_VERIFICAR:rows=>rows[0][7]=0,
    SIN_DETALLE:rows=>rows.length=0,
    SIN_CORTE:(_,pub)=>pub[7]=0,
    DIFERENCIA:(_,pub)=>pub[4]++,
    REPETIDO:rows=>rows[0][1]=rows[1][1],
    DUPLICADO:(_,pub)=>ranking.push([...pub]),
    SALDO_NEGATIVO:(rows,pub)=>{
      rows.push(['SALDO_NEGATIVO',6,6,from,'AJUSTE',-1,-100,1],
        ['SALDO_NEGATIVO',7,1,through,'VENTA',1,100,1]);
    },
  }))seed(sku,each,even,{adjust});
  await pool.query('INSERT INTO carrito_invitado_ranking_arm VALUES ?',[ranking]);
  await pool.query('INSERT INTO erp_movimientos_arm_ensayo VALUES ?',[detail]);
  const [result]=await pool.execute(query,['2026-12-16']);
  const rows=new Map(result.map(r=>[r.sku,r]));
  assert.equal(rows.size,19);
  assert.equal(rows.size,result.length);
  assert.deepEqual((await pool.execute(query,['2026-12-17']))[0],[]);
  const pct=['pct_u1','pct_u3','pct_f1','pct_f3'];
  function check(sku,state,reason,expected){
    const r=rows.get(sku);
    assert.equal(r.estado,state,sku);
    assert.equal(r.motivo,reason,sku);
    if(expected)assert.deepEqual(pct.map(k=>Number(r[k])),expected,sku);
    if(state==='NO_MEDIDO')assert(pct.every(k=>r[k]===null),sku);
    assert(!('comprador' in r || 'movimiento' in r));
  }
  for(const sku of ['IGUALES','NETO']){
    check(sku,'DISTRIBUIDO','NINGUNA',[20,60,20,60]);
    assert.equal(Number(rows.get(sku).compradores),5);
  }
  check('UMBRAL_U1','CONCENTRADO','UNIDADES',[50,75,20,60]);
  check('UMBRAL_U3','CONCENTRADO','UNIDADES',[30,80,20,60]);
  check('UMBRAL_F1','CONCENTRADO','FACTURACION',[20,60,50,75]);
  check('UMBRAL_F3','CONCENTRADO','FACTURACION',[20,60,35,80]);
  check('AMBAS','CONCENTRADO','AMBAS',[30,80,35,80]);
  check('JUSTO_DEBAJO','DISTRIBUIDO','NINGUNA');
  for(const sku of ['POCOS','POCAS'])check(sku,'NO_MEDIDO','MUESTRA_INSUFICIENTE');
  for(const sku of ['FALTA_ID','SIN_FECHA','SIN_VERIFICAR','SIN_DETALLE','SIN_CORTE',
    'DIFERENCIA','REPETIDO','DUPLICADO','SALDO_NEGATIVO'])check(sku,'NO_MEDIDO','DATOS_INCOMPLETOS');
  console.log('PASS · 19 SKU ficticios. 14 días ART, netos, umbrales por ambas métricas, calidad y muestra.');
  // Sin dispersion en la vista, comprobamos la consulta real y su orden de desempate.
  const {readQuickSales,compareUnits}=load('@/lib/guestQuick');
  const items=await readQuickSales(pool,['IGUALES','NETO'],from,through);
  assert.deepEqual(items.sort(compareUnits).map(x=>x.sku),['IGUALES','NETO']);
  assert(items.every(r=>!('spread' in r)));
  console.log('PASS · Vista sin columna dispersion aceptada por las sugerencias y los diseños.');
};
