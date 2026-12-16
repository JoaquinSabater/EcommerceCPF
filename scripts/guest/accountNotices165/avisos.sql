-- 1.6.5 · Solo en réplica nueva, después de carrito_invitado_acuses.
-- Una intención por preliminar y destinatario. El ERP resuelve el canal y el contacto al entregar.
CREATE TABLE carrito_cuenta_avisos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  pedido_id BIGINT NOT NULL,
  cliente_id BIGINT NOT NULL CHECK (cliente_id>0),
  vendedor_id BIGINT NOT NULL CHECK (vendedor_id>0),
  auth_id BIGINT NOT NULL CHECK (auth_id>0),
  destinatario ENUM('cliente','vendedor') NOT NULL,
  entrega CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  estado ENUM('pending','sending','sent','skipped','review') NOT NULL DEFAULT 'pending',
  motivo ENUM('identidad','canal','incierto') NULL,
  creado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (pedido_id) REFERENCES carrito_invitado_acuses(pedido_id),
  UNIQUE (pedido_id,destinatario),
  INDEX (estado,id)
) ENGINE=InnoDB;
