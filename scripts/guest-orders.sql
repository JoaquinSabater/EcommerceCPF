-- Solo después de validar el esquema y la versión de la tienda en destino.
CREATE TABLE carrito_invitado_acuses (
  cart_id BINARY(16) PRIMARY KEY,
  cliente_id BIGINT NOT NULL,
  huella BINARY(32) NOT NULL,
  pedido_id BIGINT NULL,
  creado TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY un_pedido (pedido_id)
) ENGINE=InnoDB;
