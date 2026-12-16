-- 1.6.9 · Instalar una vez en la réplica antes de preparar operadores.
-- El esquema no agrega permisos, usuarios ni columnas a clientes o vendedores.
CREATE TABLE fotos_operadores_169 (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  usuario VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  activo TINYINT UNSIGNED NOT NULL DEFAULT 1,
  clave_hash VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NULL,
  alta_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  alta_vence BIGINT UNSIGNED NULL,
  intentos INT UNSIGNED NOT NULL DEFAULT 0,
  bloqueo_hasta BIGINT UNSIGNED NOT NULL DEFAULT 0,
  creado DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (activo IN (0,1)),
  CHECK (clave_hash IS NULL OR alta_hash IS NULL)
) ENGINE=InnoDB;

CREATE TABLE fotos_sesiones_169 (
  huella CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  operador_id INT UNSIGNED NOT NULL UNIQUE,
  vence BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (operador_id) REFERENCES fotos_operadores_169(id)
) ENGINE=InnoDB;

CREATE TABLE fotos_eventos_169 (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  operador_id INT UNSIGNED NOT NULL,
  item_id BIGINT UNSIGNED NOT NULL,
  posicion ENUM('cover','photo','photo2','photo3','photo4') NOT NULL,
  fecha DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (operador_id) REFERENCES fotos_operadores_169(id),
  INDEX fotos_por_item_169 (item_id,fecha)
) ENGINE=InnoDB;
