-- 1.6.6 · Réplica aislada. Las altas conservan sus acuses originales.
-- INT firmado para el enlace con avisos. Cotejar con la copia real antes de integrar.
-- Una sola inserción completa por operación. El usuario de la tienda solo necesita SELECT e INSERT.
CREATE TABLE carrito_recompra_acuses (
  cart_id BINARY(16) NOT NULL PRIMARY KEY,
  cliente_id BIGINT NOT NULL CHECK (cliente_id>0),
  auth_id BIGINT NOT NULL CHECK (auth_id>0),
  vendedor_id BIGINT NOT NULL CHECK (vendedor_id>0),
  tecnico TINYINT NOT NULL CHECK (tecnico IN (0,1)),
  huella BINARY(32) NOT NULL,
  seleccion BINARY(32) NOT NULL,
  pedido_id INT NOT NULL UNIQUE CHECK (pedido_id>0),
  contenido JSON NOT NULL,
  creado TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (JSON_TYPE(contenido)='OBJECT' AND JSON_CONTAINS_PATH(contenido,'all','$.pedido','$.items','$.totalCentavos')
    AND JSON_TYPE(JSON_EXTRACT(contenido,'$.items'))='ARRAY' AND JSON_LENGTH(contenido,'$.items') BETWEEN 1 AND 250
    AND JSON_EXTRACT(contenido,'$.pedido')=pedido_id AND JSON_EXTRACT(contenido,'$.totalCentavos')>0),
  INDEX por_cliente (cliente_id,creado)
) ENGINE=InnoDB;
