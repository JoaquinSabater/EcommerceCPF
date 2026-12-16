-- Sólo en una réplica desechable. Control de entrega, sin contenido comercial.
CREATE TABLE carrito_envio_1610 (
  operacion BINARY(32) PRIMARY KEY,
  seleccion BINARY(32) NOT NULL,
  estado ENUM('reviewing','quote','pending','recorded','rejected') NOT NULL,
  revision BINARY(16) NOT NULL,
  sello BINARY(32) NULL,
  acuse BIGINT UNSIGNED NULL,
  actualizado TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK ((estado='recorded')=(acuse IS NOT NULL)),
  CHECK ((estado='quote')=(sello IS NOT NULL))
) ENGINE=InnoDB;
