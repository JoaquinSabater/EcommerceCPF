'use strict';
// Sólo generador de muestras. No es una migración del CRM ni del ERP.
const assert=require('node:assert/strict');
module.exports=async function maestros(pool){
  const [[s]]=await pool.query('SELECT DATABASE() db, @@global.skip_networking localOnly, @@global.event_scheduler eventos');
  assert(/^(prueba|tienda)_[a-f0-9]{16}$/.test(s.db)&&Number(s.localOnly)===1&&['OFF','DISABLED'].includes(s.eventos));
  await pool.query('CREATE TABLE provincia(id INT PRIMARY KEY,nombre VARCHAR(100) NOT NULL) ENGINE=InnoDB');
  await pool.query('CREATE TABLE localidad(id INT PRIMARY KEY,nombre VARCHAR(120) NOT NULL,provincia_id INT NOT NULL,codigopostal VARCHAR(12),FOREIGN KEY(provincia_id) REFERENCES provincia(id)) ENGINE=InnoDB');
  await pool.query('CREATE TABLE condiciones_iva(id INT PRIMARY KEY,descripcion VARCHAR(100) NOT NULL) ENGINE=InnoDB');
  await pool.query("INSERT INTO provincia VALUES (101,'Buenos Aires'),(102,'Provincia de ensayo')");
  await pool.query("INSERT INTO localidad VALUES (501,'Ciudad de ensayo',101,'8000'), (502,'Ciudad de muestra',101,'8000'), (503,'Ciudad de ensayo',102,'9000')");
  await pool.query("INSERT INTO condiciones_iva VALUES (71,'Régimen de ensayo'),(72,'Otra condición')");
  await pool.query(`CREATE TABLE prospectos(
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    cuit VARCHAR(16) NOT NULL UNIQUE,
    telefono VARCHAR(24) NOT NULL UNIQUE,
    email VARCHAR(160) NOT NULL UNIQUE,
    nombre VARCHAR(100), apellido VARCHAR(100), razon_social VARCHAR(80),
    provincia_id INT, vendedor_id INT NOT NULL, convertido TINYINT NOT NULL DEFAULT 0,
    FOREIGN KEY(provincia_id) REFERENCES provincia(id), FOREIGN KEY(vendedor_id) REFERENCES vendedores(id)
  ) ENGINE=InnoDB AUTO_INCREMENT=8000`);
  await pool.query(`ALTER TABLE clientes MODIFY nombre VARCHAR(100), MODIFY apellido VARCHAR(100),
    ADD contacto VARCHAR(80), ADD domicilio VARCHAR(120), ADD localidad_id INT, ADD condicion_iva_id INT`);
  await pool.query(`ALTER TABLE pedido_preliminar ADD estado VARCHAR(24) NULL,
    ADD estado_preliminar VARCHAR(24), ADD categoria_principal_id INT`);
  await pool.query('ALTER TABLE pedido_preliminar_detalle ADD estado_detalle VARCHAR(24) NULL');
};
