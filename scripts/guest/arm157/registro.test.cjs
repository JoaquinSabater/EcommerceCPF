'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {registrarTecnico}=require('./registro.cjs');

const nombre='ARM – Captación Digital';
const id=901;
const vendedor={id,nombre_exacto:1,excluir_informes:1};
const reserva={id:1,vendedor_id:id,activo:1};
function replica({server={},tables=5,triggers=0,existing=[],sellers=[vendedor],history,fail=false}={}){
  const steps=[];
  let active=false;
  const cx={
    async query(q){
      if(q.startsWith('SELECT DATABASE()'))return [[{db:'cpf_carrito_ensayo',offline:1,eventos:'OFF',motor:'8.4.13',...server}]];
      if(q.includes('information_schema.TABLES'))return [[{n:tables}]];
      if(q.includes('information_schema.TRIGGERS'))return [[{n:triggers}]];
      assert.equal(q,'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      steps.push('aislar');
    },
    async beginTransaction(){assert(!active);active=true;steps.push('inicio')},
    async execute(q,params){
      assert(active);
      if(q==='SELECT id,vendedor_id,activo FROM carrito_invitado_tecnico FOR UPDATE'){
        steps.push('reserva');return [existing];
      }
      if(q.includes('FROM vendedores')){
        assert.doesNotMatch(q,/excluir_informes/i);
        assert.match(q,/^SELECT id,/);
        assert.match(q,/AS BINARY\)=CAST\(CONVERT\(\? USING utf8mb4\) AS BINARY\)/);
        assert.match(q,/WHERE id=\? OR nombre=\? FOR UPDATE$/);
        assert.deepEqual(params,[nombre,id,nombre]);
        steps.push('vendedor');return [sellers];
      }
      assert.deepEqual(params,[id]);
      const table=q.match(/^SELECT 1 FROM (clientes|pedido_preliminar|pedidos) WHERE vendedor_id=\? LIMIT 1 FOR SHARE$/)?.[1];
      if(table){
        steps.push(table);
        return [table===history?[{}]:[]];
      }
      assert.equal(q,'INSERT INTO carrito_invitado_tecnico (id,vendedor_id,activo) VALUES (1,?,1)');
      steps.push('insertar');
      if(fail)throw Error('Interrupción');
      return [{affectedRows:1}];
    },
    async commit(){assert(active);active=false;steps.push('confirmar')},
    async rollback(){assert(active);active=false;steps.push('revertir')}
  };
  return {cx,steps};
}

test('Sin identificación positiva exacta ni réplica aislada no se inicia la transacción',async()=>{
  for(const bad of [undefined,null,0,-1,1.5,'901',Infinity,Number.MAX_SAFE_INTEGER+1]){
    const {cx,steps}=replica();
    await assert.rejects(registrarTecnico(cx,bad),/inválido/);
    assert.deepEqual(steps,[]);
  }
  for(const options of [{server:{db:'otra'}},{server:{offline:0}},{server:{eventos:'ON'}},
    {server:{motor:'5.7'}},{tables:4},{triggers:1}]){
    const {cx,steps}=replica(options);
    await assert.rejects(registrarTecnico(cx,id));
    assert.deepEqual(steps,[]);
  }
});
test('La reserva técnica funciona con ambos modos de informes sin consultar ni modificar el indicador',async()=>{
  for(const excluir_informes of [0,1]){
    const row=Object.freeze({...vendedor,excluir_informes});
    const first=replica({sellers:[row]});
    assert.equal(await registrarTecnico(first.cx,id),'registrado');
    assert.deepEqual(first.steps.slice(-2),['insertar','confirmar']);
    const again=replica({sellers:[row],existing:[reserva]});
    assert.equal(await registrarTecnico(again.cx,id),'repetido');
    assert(!again.steps.includes('insertar'));
    assert.equal(row.excluir_informes,excluir_informes);
  }
});
test('Sólo se registra un vendedor reservado preexistente, único y de nombre exacto',async()=>{
  for(const sellers of [[],[vendedor,vendedor],[{...vendedor,id:902}],[{...vendedor,nombre_exacto:0}],
    [{...vendedor,excluir_informes:0,nombre_exacto:0}]]){
    const {cx,steps}=replica({sellers});
    await assert.rejects(registrarTecnico(cx,id),/vendedor reservado/);
    assert.deepEqual(steps,['aislar','inicio','reserva','vendedor','revertir']);
  }
});
test('Una reserva anterior diferente o desactivada no se reemplaza ni se reactiva',async()=>{
  for(const existing of [[{...reserva,vendedor_id:902}],[{...reserva,activo:0}],[reserva,reserva]]){
    const {cx,steps}=replica({existing});
    await assert.rejects(registrarTecnico(cx,id),/desactivada/);
    assert.deepEqual(steps,['aislar','inicio','reserva','revertir']);
  }
});
test('El historial impide la reserva incluso ante reintentos',async()=>{
  for(const history of ['clientes','pedido_preliminar','pedidos'])for(const existing of [[],[reserva]]){
    const {cx,steps}=replica({history,existing});
    await assert.rejects(registrarTecnico(cx,id),new RegExp('historial en '+history));
    assert.deepEqual(steps.slice(-2),[history,'revertir']);
    assert(!steps.includes('insertar'));
  }
});
test('Una sola escritura en la tabla auxiliar, reintento sin escritura y fallo con reversión',async()=>{
  const checked=['aislar','inicio','reserva','vendedor','clientes','pedido_preliminar','pedidos'];
  const first=replica({server:{db:'prueba_0123456789abcdef'}});
  assert.equal(await registrarTecnico(first.cx,id),'registrado');
  assert.deepEqual(first.steps,[...checked,'insertar','confirmar']);
  const retry=replica({existing:[reserva]});
  assert.equal(await registrarTecnico(retry.cx,id),'repetido');
  assert.deepEqual(retry.steps,[...checked,'confirmar']);
  const failure=replica({fail:true});
  await assert.rejects(registrarTecnico(failure.cx,id),/Interrupción/);
  assert.deepEqual(failure.steps,[...checked,'insertar','revertir']);
});
