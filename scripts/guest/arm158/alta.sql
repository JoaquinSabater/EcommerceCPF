-- 1.5.10 · Sólo para banco aislado. La referencia ARM y la del CRM son independientes.
CREATE TABLE arm_ingresos_web (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  serie CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE
) ENGINE=InnoDB AUTO_INCREMENT=1000000001;

-- Sólo el adaptador de confianza asocia una oportunidad de WhatsApp al CRM.
CREATE TABLE arm_mapa_crm (
  prospecto_id BIGINT PRIMARY KEY,
  crm_id BIGINT NOT NULL UNIQUE,
  UNIQUE (prospecto_id,crm_id),
  FOREIGN KEY (prospecto_id) REFERENCES arm_oportunidades(prospecto_id),
  FOREIGN KEY (crm_id) REFERENCES prospectos(id)
) ENGINE=InnoDB;

CREATE TABLE arm_solicitudes (
  pedido_id BIGINT NOT NULL PRIMARY KEY,
  cliente_id INT NOT NULL UNIQUE,
  prospecto_id BIGINT NOT NULL UNIQUE,
  vendedor_id INT NOT NULL,
  revision BIGINT NOT NULL CHECK (revision>0),
  huella CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  crm_id BIGINT NOT NULL UNIQUE,
  ficha_original JSON NOT NULL,
  ficha JSON NOT NULL,
  nombre VARCHAR(100) GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.nombre'))) STORED,
  apellido VARCHAR(100) GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(ficha,'$.apellido'))) STORED,
  provincia_id INT GENERATED ALWAYS AS (JSON_EXTRACT(ficha,'$.provincia_id')) STORED,
  localidad_id INT GENERATED ALWAYS AS (JSON_EXTRACT(ficha,'$.localidad_id')) STORED,
  condicion_iva_id INT GENERATED ALWAYS AS (JSON_EXTRACT(ficha,'$.condicion_iva_id')) STORED,
  FOREIGN KEY (prospecto_id,crm_id) REFERENCES arm_mapa_crm(prospecto_id,crm_id),
  intento CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  titular CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  canal ENUM('web','whatsapp') NOT NULL,
  total_centavos BIGINT NOT NULL CHECK (total_centavos>=20000),
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (prospecto_id) REFERENCES arm_oportunidades(prospecto_id),
  FOREIGN KEY (pedido_id) REFERENCES pedido_preliminar(id),
  FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  FOREIGN KEY (vendedor_id) REFERENCES vendedores(id)
) ENGINE=InnoDB;

-- Una misma identidad comercial no puede producir dos altas simultáneas.
CREATE TABLE arm_intentos (
  intento CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY
) ENGINE=InnoDB;

CREATE TABLE arm_identidades (
  tipo ENUM('comercio','correo','telefono') NOT NULL,
  referencia CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  intento CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (tipo,referencia)
) ENGINE=InnoDB;
