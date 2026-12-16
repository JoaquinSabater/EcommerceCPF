-- 1.6.6 | 16/12/2026 | Tecnología. Solo con instalar.cjs y en copia aislada.
-- La última publicación siempre reemplaza a la anterior, aun si queda retenida.
CREATE TABLE carrito_invitado_publicacion (
  id TINYINT NOT NULL PRIMARY KEY CHECK (id=1),
  archivo VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
  estado VARCHAR(20) NOT NULL,
  version VARCHAR(32),
  comprobada BIGINT,
  cantidad INT,
  shaFilas CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
  filasJson MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  vence BIGINT,
  venceEn BIGINT,
  retenida_en BIGINT NULL
) ENGINE=InnoDB;

INSERT INTO carrito_invitado_publicacion (id,estado) VALUES (1,'retenida');

CREATE SQL SECURITY INVOKER VIEW carrito_invitado_lista_arm AS
 SELECT archivo, estado, version, comprobada, cantidad, shaFilas, filasJson, vence, venceEn
 FROM carrito_invitado_publicacion WHERE id=1;

-- Registrar revocaciones y retenciones aunque aún no se haya recibido el alta.
CREATE TABLE carrito_invitado_revision (
  cliente_id BIGINT NOT NULL PRIMARY KEY CHECK (cliente_id>0),
  revision BIGINT NOT NULL CHECK (revision>=0),
  estado ENUM('retenida','revocada','recibida') NOT NULL
) ENGINE=InnoDB;

-- Un dictamen vigente por cuenta. Sin valores afirmativos por defecto.
-- La referencia enlaza una verificación del ERP o Administración sin copiar comprobantes.
CREATE TABLE carrito_invitado_dictamen (
  cliente_id BIGINT NOT NULL PRIMARY KEY CHECK (cliente_id>0),
  revision BIGINT NOT NULL CHECK (revision>0),
  referencia VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  auth_id BIGINT NOT NULL CHECK (auth_id>0),
  vendedor_id BIGINT NOT NULL CHECK (vendedor_id>0),
  alta_verificada TINYINT NOT NULL CHECK (alta_verificada IN (0,1)),
  condiciones_verificadas TINYINT NOT NULL CHECK (condiciones_verificadas IN (0,1)),
  recompra_verificada TINYINT CHECK (recompra_verificada IN (0,1)),
  pago_conciliado TINYINT NOT NULL CHECK (pago_conciliado IN (0,1)),
  remito_id BIGINT,
  comprobada BIGINT NOT NULL,
  vence BIGINT NOT NULL,
  CHECK (vence>comprobada AND vence-comprobada<=7200000),
  CHECK (CHAR_LENGTH(TRIM(referencia))>=8)
) ENGINE=InnoDB;

-- La configuración empieza vacía. El ID reservado sigue excluido del canal humano
-- aunque se desactive el piloto. Desactivar con activo=0, sin borrar ni reasignar el ID.
CREATE TABLE carrito_invitado_tecnico (
  id TINYINT PRIMARY KEY CHECK (id=1),
  vendedor_id BIGINT UNIQUE NOT NULL CHECK (vendedor_id>0),
  activo TINYINT NOT NULL CHECK (activo IN (0,1))
) ENGINE=InnoDB;

-- Verificamos la cuenta y la asignación actuales. Un pedido por sí solo no da beneficios.
CREATE SQL SECURITY INVOKER VIEW carrito_invitado_habilitacion AS
 SELECT d.cliente_id, d.alta_verificada, d.revision, d.vence, d.referencia, d.auth_id, d.vendedor_id, IF(t.id IS NULL,0,1) AS tecnico,
        CASE WHEN c.Distribuidor=0 THEN d.condiciones_verificadas ELSE 0 END AS condiciones_verificadas,
        CASE
          WHEN d.recompra_verificada=0 AND d.pago_conciliado=0 AND d.remito_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM remitos r WHERE r.cliente_id=c.id
              AND r.tipo_remito='normal' AND (r.estado IS NULL OR r.estado<>'anulado')) THEN 0
          WHEN d.recompra_verificada=1 AND d.pago_conciliado=1 AND d.remito_id>0
            AND entregado.id IS NOT NULL THEN 1
          ELSE NULL END AS recompra_verificada
 FROM carrito_invitado_dictamen d
 JOIN carrito_invitado_revision rr ON rr.cliente_id=d.cliente_id AND rr.revision=d.revision AND rr.estado='recibida'
 JOIN clientes c ON c.id=d.cliente_id AND c.habilitado=1 AND c.id<>2223
   AND COALESCE(c.razon_social,'')<>'Administrador' AND c.vendedor_id=d.vendedor_id
 JOIN vendedores v ON v.id=c.vendedor_id AND v.id>0
 JOIN clientes_auth ca ON ca.cliente_id=c.id AND ca.id=d.auth_id
 LEFT JOIN carrito_invitado_tecnico t ON t.vendedor_id=c.vendedor_id
 LEFT JOIN remitos entrega ON entrega.id=d.remito_id AND entrega.cliente_id=c.id
   AND entrega.tipo_remito='normal' AND entrega.estado='entregado'
 LEFT JOIN pedidos entregado ON entregado.id=entrega.pedido_id AND entregado.remito_id=entrega.id
   AND entregado.cliente_id=entrega.cliente_id
 WHERE (t.id IS NULL OR (t.id=1 AND t.activo=1 AND d.alta_verificada=1
   AND d.condiciones_verificadas=1 AND c.Distribuidor=0 AND d.recompra_verificada=1
   AND d.pago_conciliado=1 AND d.remito_id>0 AND entregado.id IS NOT NULL))
   AND (SELECT COUNT(*) FROM clientes_auth a WHERE a.cliente_id=c.id)=1
   AND d.comprobada<=FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)
   AND d.vence>FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000);

-- 1.5.6 · Sólo en la copia de prueba. Una decisión independiente para altas ARM.
-- Comparte la secuencia de revisión para que una baja anule cualquier vía anterior.
-- La tienda no modifica los dictámenes ni crea vendedores.
CREATE TABLE carrito_invitado_arm_dictamen (
  cliente_id BIGINT NOT NULL PRIMARY KEY CHECK (cliente_id>0),
  serie CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  titular CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  vendedor_id BIGINT NULL CHECK (vendedor_id IS NULL OR vendedor_id>0),
  revision BIGINT NOT NULL CHECK (revision>0),
  referencia VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  auth_id BIGINT NOT NULL CHECK (auth_id>0),
  alta_verificada TINYINT NOT NULL CHECK (alta_verificada=1),
  condiciones_verificadas TINYINT NOT NULL CHECK (condiciones_verificadas=1),
  primera_verificada TINYINT NOT NULL CHECK (primera_verificada=1),
  comprobada BIGINT NOT NULL,
  vence BIGINT NOT NULL,
  CHECK (vence>comprobada AND vence-comprobada<=7200000),
  CHECK (CHAR_LENGTH(TRIM(referencia))>=8)
) ENGINE=InnoDB;

CREATE SQL SECURITY INVOKER VIEW carrito_invitado_arm_habilitacion AS
 SELECT d.cliente_id, d.serie, d.titular, d.revision, d.referencia, d.comprobada, d.vence,
        d.auth_id, d.alta_verificada, d.condiciones_verificadas, d.primera_verificada,
        c.vendedor_id, 0 AS recompra_verificada
 FROM carrito_invitado_arm_dictamen d
 JOIN carrito_invitado_revision rr ON rr.cliente_id=d.cliente_id AND rr.revision=d.revision AND rr.estado='recibida'
 JOIN clientes c ON c.id=d.cliente_id AND c.habilitado=1 AND c.id<>2223
    AND COALESCE(c.razon_social,'')<>'Administrador' AND (c.vendedor_id <=> d.vendedor_id) AND c.Distribuidor=0
 JOIN clientes_auth ca ON ca.cliente_id=c.id AND ca.id=d.auth_id
 WHERE d.alta_verificada=1 AND d.condiciones_verificadas=1 AND d.primera_verificada=1
   AND (d.vendedor_id IS NULL OR EXISTS (
     SELECT 1 FROM carrito_invitado_tecnico t JOIN vendedores v ON v.id=t.vendedor_id
     WHERE t.id=1 AND t.activo=1 AND t.vendedor_id=d.vendedor_id))
   AND (SELECT COUNT(*) FROM clientes_auth a WHERE a.cliente_id=c.id)=1
   AND d.comprobada<=FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)
   AND d.vence>FLOOR(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000)
   AND NOT EXISTS (SELECT 1 FROM pedidos p WHERE p.cliente_id=c.id)
   AND NOT EXISTS (SELECT 1 FROM remitos r WHERE r.cliente_id=c.id AND r.tipo_remito='normal')
   AND NOT EXISTS (SELECT 1 FROM pedido_preliminar pp WHERE pp.cliente_id=c.id)
   AND NOT EXISTS (SELECT 1 FROM carrito_invitado_acuses a WHERE a.cliente_id=c.id AND a.pedido_id IS NOT NULL);
