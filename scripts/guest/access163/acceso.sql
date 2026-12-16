-- 1.6.3 · Sólo para laboratorio aislado. Sin correo, enlace ni clave en claro.
CREATE TABLE arm_acceso_163 (
  pedido_id BIGINT PRIMARY KEY,
  cliente_id INT NOT NULL UNIQUE,
  envio CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  huella CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  vence BIGINT NOT NULL,
  activado TIMESTAMP(3) NULL,
  cuenta BIGINT NULL UNIQUE,
  FOREIGN KEY (pedido_id) REFERENCES arm_solicitudes(pedido_id),
  FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CHECK ((activado IS NULL) = (cuenta IS NULL))
) ENGINE=InnoDB;
