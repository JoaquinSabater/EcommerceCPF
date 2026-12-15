'use strict';
module.exports=async pool=>{
  await pool.query('CREATE TABLE carrito_invitado_habilitacion (cliente_id INT PRIMARY KEY,alta_verificada TINYINT, recompra_verificada TINYINT, condiciones_verificadas TINYINT) ENGINE=InnoDB');
  await pool.query('INSERT INTO carrito_invitado_habilitacion VALUES (37,1,0,1),(38,1,1,1),(39,0,NULL,0)');
  const reference=require('../precios.cjs')([75,95,200,100,200,200,200,200].map((unit_cents,i)=>({sku:'TEST000'+(i+1),unit_cents,step:i===3?10:1})));
  await pool.query('CREATE TABLE carrito_invitado_lista_arm (archivo VARCHAR(100),estado VARCHAR(15),version VARCHAR(20),comprobada BIGINT,cantidad INT,shaFilas CHAR(64),filasJson LONGTEXT) ENGINE=InnoDB');
  await pool.query('INSERT INTO carrito_invitado_lista_arm SET ?',reference);
};
