-- Carritos de WhatsApp, piloto 1.2 · 13/12/2026 · Tecnología
-- Propuesta para revisión en una base de ensayo. Sin cambios en tablas del ERP.
-- Requiere InnoDB y un servidor que admita JSON. La aplicación no ejecuta DDL.
-- Una sola fila conserva el último estado por titular y serie. El bloqueo de esa
-- fila serializa emisión y baja incluso si la baja llega antes de la emisión.
CREATE TABLE IF NOT EXISTS carrito_wa_series (
  recipient VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  series_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision BIGINT UNSIGNED NOT NULL,
  digest BINARY(32) NULL,
  expires_at_ms BIGINT UNSIGNED NULL,
  items JSON NULL,
  PRIMARY KEY (recipient, series_id),
  UNIQUE KEY uq_carrito_wa_activo (digest),
  KEY ix_carrito_wa_caducidad (expires_at_ms)
) ENGINE=InnoDB;

-- Sólo huellas, nunca la referencia original. Una revisión nueva no libera
-- huellas anteriores aunque la revisión anterior ya no tenga renglones activos.
CREATE TABLE IF NOT EXISTS carrito_wa_huellas (
  digest BINARY(32) NOT NULL PRIMARY KEY
) ENGINE=InnoDB;

-- Al vencer, se puede vaciar digest, expires_at_ms e items de la fila vencida.
-- Conservar la revisión máxima de la serie para impedir reintentos antiguos.
-- La vigencia se verifica al consultar aun si no se hizo esa limpieza.

-- Acuse por revisión confirmada. Se guarda en la misma transacción que el
-- pedido preliminar para poder devolver el ID si se perdió la respuesta.
-- La huella de renglones evita almacenar textos de notas o datos del cliente.
CREATE TABLE IF NOT EXISTS carrito_wa_acuses (
  digest BINARY(32) NOT NULL PRIMARY KEY,
  recipient VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  lines_digest BINARY(32) NOT NULL,
  pedido_id BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_carrito_wa_pedido (pedido_id),
  CONSTRAINT fk_carrito_wa_acuse_huella FOREIGN KEY (digest) REFERENCES carrito_wa_huellas (digest)
) ENGINE=InnoDB;
