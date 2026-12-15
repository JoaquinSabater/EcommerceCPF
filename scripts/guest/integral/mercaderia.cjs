'use strict';
// Ensayo reproducible con los cuatro artículos elegibles de esquema.sql.
const assert = require('node:assert/strict');
const a = 'TEST0001', b = 'TEST0002';
async function probar(pool) {
  const [[db]] = await pool.query('SELECT @@global.skip_networking AS offline, DATABASE() AS actual');
  assert(Number(db.offline) === 1 && /^tienda_[a-f0-9]{16}$/.test(db.actual));
  // Dos variantes del mismo diseño con distintas marcas, existencias y precios.
  await pool.query("UPDATE items SET nombre='Diseño 74 - Silky' WHERE id=1");
  await pool.query("UPDATE marcas SET nombre=IF(id=1,'Samsung','Apple') WHERE id IN (1,2)");
  await pool.query("UPDATE articulos SET item_id=1, modelo=IF(marca_id=1,'A03S','iPhone 15') WHERE codigo_interno IN (?,?)",[a,b]);
  await pool.query("UPDATE ensayo_stock SET fisico=140 WHERE sku=?",[b]);
  await pool.query("UPDATE item_detalle SET categoria_magsafe=1, categoria_ofertas=1 WHERE item_id=1");
  await pool.query("UPDATE item_detalle SET foto1_url=''"); // sin llamadas a fotos externas
  const price = new Map([[a,75],[b,95],['TEST0003',200],['TEST0004',100]]);
  return {a, b, price};
}
module.exports = {a,b,probar};
