'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async pool=>{
  const [[s]]=await pool.query('SELECT DATABASE() db, @@global.skip_networking offline');
  assert(/^prueba_[a-f0-9]{16}$/.test(s.db)&&Number(s.offline)===1);
  Object.assign(process.env,{GUEST_PENDING_V158:'1',GUEST_ARM_V156:'1',GUEST_ARM_TECHNICAL_V157:'1',
    GUEST_ARM_SELLER_ID_V157:'901',GUEST_CART_CHECKOUT:'1',GUEST_SHOW_PRICES:'1',GUEST_FIRST_MIN_CENTS:'20000'});
  await require('../mysql/lista.cjs')(pool);
  await pool.query('ALTER TABLE clientes ADD cuit_dni VARCHAR(16), ADD telefono VARCHAR(24), ADD email VARCHAR(160), ADD prospecto_id BIGINT');
  await pool.query('ALTER TABLE vendedores ADD nombre VARCHAR(80), ADD excluir_informes TINYINT DEFAULT 0');
  await pool.query('ALTER TABLE pedidos ADD vendedor_id INT NOT NULL DEFAULT 1');
  await pool.query("INSERT INTO vendedores(id,nombre,excluir_informes) VALUES(901,'ARM – Captación Digital',1)");
  const cx=await pool.getConnection();
  try{await require('../arm157/registro.cjs').registrarTecnico(cx,901)}finally{cx.release()}
  for(const name of ['../arm156/oportunidad.sql','../arm157/atribucion.sql','../whatsapp/ensayo.sql']){
    for(const sql of fs.readFileSync(path.join(__dirname,name),'utf8').replace(/^\s*--[^\n]*/gm,'').split(';').map(s=>s.trim()).filter(Boolean)){
      assert(/^CREATE (?:OR REPLACE )?(?:TABLE|SQL SECURITY INVOKER VIEW) (?:arm_|carrito_wa_)/.test(sql));
      await pool.query(sql);
    }
  }
  await require('./instalar.cjs').banco(pool);
};
