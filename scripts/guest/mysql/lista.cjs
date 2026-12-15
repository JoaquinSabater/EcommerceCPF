'use strict';
// El mismo instalador, las mismas vistas y los mismos importadores del ensayo de ERP.
const {instalar}=require('../erp/instalar.cjs');
const {publicar}=require('../erp/lista.cjs');
const {ficha}=require('../erp/lista.test.cjs');
const {registrar}=require('../erp/dictamen.cjs');
const assert=require('node:assert/strict');
const referencias=[75,95,200,100,200,200,200,200].map((unit_cents,i)=>({sku:'TEST000'+(i+1),unit_cents,step:i===3?10:1}));
function decision(id,revision=1){
  assert([37,38].includes(id));
  const t=Date.now();
  return {cliente_id:id,revision,referencia:'sintetica_'+id+'_'+revision,auth_id:id===37?1:2,vendedor_id:1,
    alta_verificada:1,condiciones_verificadas:1,recompra_verificada:id===37?0:1,pago_conciliado:id===37?0:1,
    remito_id:id===37?null:701,comprobada:t-10,vence:t+3600000};
}
async function sembrar(pool,productos=referencias){
  const cx=await pool.getConnection();
  try{
    await instalar(cx,true);
    const corte=await publicar(cx,ficha(productos),'lista-sintetica');
    assert.equal(corte.estado,'activa',corte.motivo);
    for(const id of [37,38]) assert.equal(await registrar(cx,decision(id)),'verificada');
  }finally{cx.release();}
}
module.exports=Object.assign(sembrar,{sembrar,referencias,decision});
