'use strict';
const assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
exports.banco=async pool=>{
  const [[s]]=await pool.query('SELECT DATABASE() db, @@global.skip_networking offline, @@global.event_scheduler eventos');
  assert(/^(prueba|tienda)_[a-f0-9]{16}$/.test(s.db)&&Number(s.offline)===1&&['OFF','DISABLED'].includes(s.eventos));
  const [cols]=await pool.query("SHOW COLUMNS FROM clientes_auth");
  if(!cols.some(c=>c.Field==='password_hash'))
    await pool.query('ALTER TABLE clientes_auth ADD password_hash VARCHAR(100), ADD email_verified TINYINT NOT NULL DEFAULT 0');
  await pool.query(fs.readFileSync(path.join(__dirname,'acceso.sql'),'utf8'));
  process.env.GUEST_ACCESS_KEY_V163=randomBytes(32).toString('hex');
};
