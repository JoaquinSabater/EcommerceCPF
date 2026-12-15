-- Sólo en réplica nueva. Cada fila registra una intención, nunca el contacto o el enlace.
CREATE TABLE arm_avisos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  pedido_id BIGINT NOT NULL,
  tipo ENUM('received','retained','partial','complete','shipped') NOT NULL,
  canal ENUM('email','whatsapp') NOT NULL,
  lineas SMALLINT UNSIGNED NOT NULL CHECK (lineas BETWEEN 1 AND 250),
  procesadas SMALLINT UNSIGNED NOT NULL,
  CHECK (procesadas<=lineas),
  entrega CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  estado ENUM('pending','sending','sent','skipped','review') NOT NULL DEFAULT 'pending',
  motivo ENUM('retry','uncertain','exhausted','channel','obsolete','inconsistent') NULL,
  acceso TINYINT NOT NULL DEFAULT 0,
  intentos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  creado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  actualizado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  proximo DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (pedido_id) REFERENCES arm_solicitudes(pedido_id),
  UNIQUE (pedido_id,canal,tipo,procesadas),
  INDEX (estado,proximo,id)
) ENGINE=InnoDB;
