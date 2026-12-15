'use strict';
// Ensayo reproducible con los cuatro artículos elegibles de esquema.sql.
const assert = require('node:assert/strict');
const a = 'TEST0001', b = 'TEST0002';
async function probar(pool) {
  const [[db]] = await pool.query('SELECT @@global.skip_networking AS offline, DATABASE() AS actual');
  assert(Number(db.offline) === 1 && /^tienda_[a-f0-9]{16}$/.test(db.actual));
  await pool.query("UPDATE articulos SET modelo='A17 Silky' WHERE codigo_interno IN (?,?)",[a,b]);
  await pool.query("UPDATE item_detalle SET foto1_url=''"); // sin llamadas a fotos externas
  const price = new Map([[a,75],[b,95],['TEST0003',200],['TEST0004',100]]);
  return {a, b, price};
}
module.exports = {a,b,probar};
