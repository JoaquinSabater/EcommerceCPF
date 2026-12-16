-- 1.6.6 · Solo en réplica nueva, después de recompra166/acuses.sql.
-- Cada preliminar admite un aviso al cliente y un único aviso interno.
CREATE TABLE carrito_cuenta_avisos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  pedido_id INT NOT NULL,
  cliente_id BIGINT NOT NULL CHECK (cliente_id>0),
  vendedor_id BIGINT NOT NULL CHECK (vendedor_id>0),
  auth_id BIGINT NOT NULL CHECK (auth_id>0),
  destinatario ENUM('cliente','vendedor','ventas') NOT NULL,
  interno TINYINT GENERATED ALWAYS AS (destinatario<>'cliente') STORED,
  entrega CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  estado ENUM('pending','sending','sent','skipped','review') NOT NULL DEFAULT 'pending',
  motivo ENUM('identidad','canal','incierto') NULL,
  creado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (pedido_id) REFERENCES carrito_recompra_acuses(pedido_id),
  UNIQUE (pedido_id,interno),
  INDEX (estado,id)
) ENGINE=InnoDB;
