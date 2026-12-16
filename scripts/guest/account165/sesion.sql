-- Sólo en la réplica aislada. Mantener el vencimiento aun si la limpieza se retrasa.
CREATE TABLE carrito_sesion_165 (
  huella BINARY(32) PRIMARY KEY,
  cliente_id BIGINT NOT NULL,
  vinculo BINARY(32) NOT NULL,
  vence BIGINT NOT NULL,
  INDEX caducidad (vence),
  INDEX cliente (cliente_id)
) ENGINE=InnoDB;
