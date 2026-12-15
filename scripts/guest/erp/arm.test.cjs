'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verificarPrimera}=require('./verificar-primera.cjs');
function replica({db='cpf_carrito_ensayo',offline=1,eventos='OFF',triggers=0,
  admite=['YES','YES',null,null],prospecto=['YES','YES']}={}){
  return {async query(sql){
    assert.match(sql,/^SELECT /);
    if(sql.includes('DATABASE() db'))return [[{db,offline,eventos}]];
    if(sql.includes('information_schema.TABLES')){
      assert.match(sql,/p\.COLUMN_NAME='prospecto_id'/);
      return [['clientes','pedido_preliminar','pedidos','remitos']
        .map((tabla,i)=>({tabla,motor:'InnoDB',admite:admite[i],prospecto:prospecto[i]}))];
    }
    assert.match(sql,/information_schema.TRIGGERS/);
    return [[{n:triggers}]];
  }};
}
test('Metadatos ARM. Se excluyen bases ajenas, TCP y eventos automáticos',async()=>{
  for(const data of [{db:'otra'},{offline:0},{eventos:'ON'}])await assert.rejects(verificarPrimera(replica(data)));
});
test('Metadatos ARM. Modo técnico explícito admite vendedor obligatorio con lectura de Mis Pedidos',async()=>{
  const obligatorio=['NO','NO','NO','NO'];
  assert.equal((await verificarPrimera(replica({admite:obligatorio}))).bloqueo,true);
  for(const admite of [obligatorio,['YES','NO','YES',null]]){
    const r=await verificarPrimera(replica({admite}),{tecnico:true});
    assert.equal(r.bloqueo,false);
    assert.equal(r.modo,'tecnico');
    assert.match(r.pendiente,/comisiones/);
  }
  for(let i=0;i<3;i++){
    const admite=[...obligatorio];
    admite[i]=null;
    assert.equal((await verificarPrimera(replica({admite}),{tecnico:true})).bloqueo,true);
  }
  for(const data of [{triggers:1},{prospecto:['YES','NO']},{prospecto:[null,'YES']}]){
    assert.equal((await verificarPrimera(replica({admite:obligatorio,...data}),{tecnico:true})).bloqueo,true);
  }
  await assert.rejects(verificarPrimera(replica(),{tecnico:'1'}));
});
test('Metadatos ARM. Alta, preliminar, definitivo y remito con vendedor obligatorio bloquean la prueba',async()=>{
  for(let i=0;i<4;i++){
    const admite=['YES','YES',null,null];
    admite[i]='NO';
    assert.equal((await verificarPrimera(replica({admite}))).bloqueo,true);
  }
  assert.equal((await verificarPrimera(replica({triggers:1}))).bloqueo,true);
  assert.equal((await verificarPrimera(replica({admite:[null,'YES',null,null]}))).bloqueo,true);
});
test('Metadatos ARM. Un resultado compatible deja pendiente la validación real',async()=>{
  const report=await verificarPrimera(replica());
  assert.equal(report.bloqueo,false);
  assert.equal(report.vendedor_id.pedidos,'columna ausente');
  assert.ok(report.pendiente.includes('réplica'));
  assert.deepEqual(report.motivos,[]);
  assert.deepEqual(report.prospecto_id,{clientes:'admite NULL',pedido_preliminar:'admite NULL'});
});
test('Metadatos ARM. El cliente puede exigir un prospecto vinculado. El preliminar requiere NULL',async()=>{
  const report=await verificarPrimera(replica({prospecto:['NO','YES']}));
  assert.equal(report.bloqueo,false);
  assert.equal(report.prospecto_id.clientes,'obligatorio');
  for(const [prospecto,tabla,motivo] of [
    [[null,'YES'],'clientes','columna ausente'],
    [['YES',null],'pedido_preliminar','columna ausente'],
    [['YES','NO'],'pedido_preliminar','obligatorio']
  ]){
    const info=await verificarPrimera(replica({prospecto}));
    assert.equal(info.bloqueo,true);
    assert.equal(info.prospecto_id[tabla],motivo);
    assert.ok(info.motivos.some(m=>m.startsWith(tabla+'.prospecto_id')&&m.includes(motivo)));
  }
});
