-- Carrito 1.6.2 · Solo en réplica nueva. Sin alterar pedidos, reservas ni precios.
CREATE TABLE carrito_intencion_162 (
  clave BINARY(32) PRIMARY KEY,
  entorno ENUM('ensayo','interno','comercial') NOT NULL DEFAULT 'ensayo',
  preliminar BIGINT NULL UNIQUE,
  creada TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (preliminar) REFERENCES pedido_preliminar(id)
) ENGINE=InnoDB;

CREATE TABLE carrito_demanda_162 (
  clave BINARY(32) NOT NULL,
  sku VARCHAR(30) NOT NULL,
  solicitada INT NOT NULL CHECK (solicitada BETWEEN 1 AND 9999),
  ofrecida INT NOT NULL,
  aceptada INT NULL CHECK (aceptada BETWEEN 0 AND 9999),
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (clave,sku),
  CHECK (ofrecida BETWEEN 0 AND solicitada),
  FOREIGN KEY (clave) REFERENCES carrito_intencion_162(clave)
) ENGINE=InnoDB;

-- Contrato de lectura del ERP. En el banco se simula con una tabla vacía.
-- La tienda no escribe esta tabla. Cada rectificación lleva una revisión nueva.
CREATE TABLE carrito_compra_162 (
  definitivo BIGINT NOT NULL CHECK (definitivo>0),
  sku VARCHAR(30) NOT NULL,
  revision BIGINT NOT NULL CHECK (revision>0),
  unidades_netas INT NOT NULL CHECK (unidades_netas BETWEEN 0 AND 9999),
  conciliada TINYINT NOT NULL CHECK (conciliada IN (0,1)),
  PRIMARY KEY (definitivo,sku,revision)
) ENGINE=InnoDB;

-- Un pedido definitivo sin respaldo comercial por SKU no demuestra compra efectiva.
-- Una referencia inconsistente, en revisión o revertida deja comprada en NULL.
CREATE SQL SECURITY INVOKER VIEW carrito_resultado_162 AS
 SELECT i.entorno,i.preliminar,d.registro,d.sku,d.solicitada,d.ofrecida,d.aceptada,
        d.solicitada-d.ofrecida AS faltante_observado,
        CASE WHEN d.aceptada IS NOT NULL THEN
          GREATEST(0,d.solicitada-GREATEST(d.ofrecida,d.aceptada)) END AS faltante_tras_ajuste,
        CASE WHEN f.definitivo_id IS NOT NULL THEN l.cantidad_solicitada END AS convertida,
        CASE WHEN f.definitivo_id IS NOT NULL AND v.conciliada=1 AND v.unidades_netas<=l.cantidad_solicitada
             THEN v.unidades_netas END AS comprada
 FROM carrito_intencion_162 i
 JOIN carrito_demanda_162 d ON d.clave=i.clave
 LEFT JOIN (
   SELECT pedido_preliminar_id,articulo_codigo_interno,MIN(pedido_id) AS pedido_id,
          MIN(cantidad_solicitada) AS cantidad_solicitada
   FROM pedido_preliminar_detalle
   GROUP BY pedido_preliminar_id,articulo_codigo_interno HAVING COUNT(*)=1
 ) l ON l.pedido_preliminar_id=i.preliminar AND l.articulo_codigo_interno=d.sku
    AND l.cantidad_solicitada=d.aceptada
 LEFT JOIN arm_pedidos_definitivos f ON f.pedido_id=i.preliminar AND f.definitivo_id=l.pedido_id
 LEFT JOIN carrito_compra_162 v ON v.definitivo=f.definitivo_id AND v.sku=d.sku
   AND v.revision=(SELECT MAX(a.revision) FROM carrito_compra_162 a
                   WHERE a.definitivo=f.definitivo_id AND a.sku=d.sku);

-- Los datos de ensayo e internos nunca entran en el indicador comercial.
CREATE SQL SECURITY INVOKER VIEW carrito_quiebres_162 AS
 SELECT registro,sku,solicitada,ofrecida,aceptada,faltante_observado,faltante_tras_ajuste,convertida,comprada
 FROM carrito_resultado_162 WHERE entorno='comercial' AND faltante_observado>0;
