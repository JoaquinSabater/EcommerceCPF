'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function instalar(db){
  const [[s]]=await db.query('SELECT DATABASE() db, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert(/^(cpf_carrito_ensayo|(?:prueba|tienda)_[a-f0-9]{16})$/.test(s.db));
  assert.equal(Number(s.offline),1);
  assert(['OFF','DISABLED'].includes(s.eventos));
  await db.query('SELECT pedido_id,definitivo_id FROM arm_pedidos_definitivos LIMIT 0');
  const statements=fs.readFileSync(path.join(__dirname,'demanda.sql'),'utf8').replace(/^\s*--[^\n]*/gm,'').split(';');
  for(const q of statements.map(s=>s.trim()).filter(Boolean)){
    assert(/^CREATE (TABLE|SQL SECURITY INVOKER VIEW) carrito_[a-z]+_162\b/.test(q));
    await db.query(q);
  }
  await db.query('SELECT * FROM carrito_quiebres_162 LIMIT 0');
};
