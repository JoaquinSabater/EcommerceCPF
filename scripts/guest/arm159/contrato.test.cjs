'use strict';
// Complementa los ensayos MySQL y navegador. No requiere ni abre una conexión.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.resolve(__dirname,file),'utf8');

test('La tienda y el instalador no escriben en pedidos definitivos ni en remitos',()=>{
  const files=['../arm158/instalar.cjs','../arm158/validar.cjs','../arm158/alta.sql','../arm158/bloqueo.sql',
    '../arm156/oportunidad.sql','../arm157/atribucion.sql','../../../src/lib/guestPending.ts',
    '../../../src/lib/waSelection.ts','../../../src/lib/armOpportunity.ts'];
  for(const file of files){
    const source=read(file);
    assert.doesNotMatch(source,/\b(?:ALTER\s+TABLE|DROP\s+TABLE|TRUNCATE(?:\s+TABLE)?|INSERT\s+(?:IGNORE\s+)?INTO|DELETE\s+FROM|UPDATE|REPLACE\s+INTO)\s+(?:pedidos|remitos)\b/i,file);
    assert.doesNotMatch(source,/CREATE\s+TRIGGER[^;]+?\bON\s+(?:pedidos|remitos)\b/i,file);
    assert.doesNotMatch(source,/\b(?:pedidos|remitos)\.pedido_preliminar_id\b/i,file);
  }
});

test('Generar definitivos de muestra exige una base efímera local antes de escribir',async()=>{
  const {convertir}=require('../arm158/simular-erp.cjs');
  for(const s of [{base:'cpf_carrito_ensayo',offline:1,eventos:'OFF'},
    {base:'tienda_0123456789abcdef',offline:0,eventos:'OFF'},
    {base:'prueba_0123456789abcdef',offline:1,eventos:'ON'}]){
    let inicio=false;
    const cx={query:async()=>[[s]],beginTransaction:async()=>{inicio=true},rollback:async()=>{},release:()=>{}};
    await assert.rejects(convertir({getConnection:async()=>cx},1,2,['TEST0003']),{code:'ERR_ASSERTION'});
    assert.equal(inicio,false);
  }
});
