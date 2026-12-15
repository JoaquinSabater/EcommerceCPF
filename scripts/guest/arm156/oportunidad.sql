-- 1.5.9 · Solo en la réplica efímera. Ninguna escritura sobre tablas del CRM o ERP.
-- La serie identifica el borrador. Ni el teléfono ni el titular identifican un comercio.
CREATE TABLE arm_oportunidades (
  prospecto_id BIGINT PRIMARY KEY CHECK (prospecto_id>0),
  comercio CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  serie CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  titular CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  captador ENUM('ARM_CAPTACION_DIGITAL') NOT NULL,
  canal ENUM('whatsapp','web') NOT NULL,
  origen ENUM('web','campana','referido','organico','otro') NOT NULL,
  origen_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  solicitada TINYINT NOT NULL DEFAULT 0 CHECK (solicitada IN (0,1)),
  cliente_id BIGINT UNIQUE,
  alta_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
  pedido_id BIGINT UNIQUE,
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK ((cliente_id IS NULL AND alta_ref IS NULL AND pedido_id IS NULL)
    OR (cliente_id IS NOT NULL AND cliente_id>0 AND solicitada=1 AND alta_ref IS NOT NULL)),
  CHECK (pedido_id IS NULL OR pedido_id>0),
  UNIQUE (prospecto_id,cliente_id,pedido_id)
) ENGINE=InnoDB;

-- Tabla de entrada independiente. Solo el validador de ensayo puede cargarla.
-- Una fila que falta, vence, cambia de referencia o no tiene los tres vistos buenos bloquea el cierre.
CREATE TABLE arm_altas_verificadas (
  prospecto_id BIGINT PRIMARY KEY CHECK (prospecto_id>0),
  comercio CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  titular CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cliente_id BIGINT NOT NULL UNIQUE CHECK (cliente_id>0),
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  vence BIGINT NOT NULL CHECK (vence>0),
  administracion TINYINT NOT NULL CHECK (administracion IN (0,1)),
  ventas TINYINT NOT NULL CHECK (ventas IN (0,1)),
  identidad TINYINT NOT NULL CHECK (identidad IN (0,1)),
  revision BIGINT NOT NULL CHECK (revision>0),
  vendedor_tecnico_id BIGINT NULL CHECK (vendedor_tecnico_id IS NULL OR vendedor_tecnico_id>0)
) ENGINE=InnoDB;

-- La tienda sólo agrega la foto del cierre del carrito en la transacción del acuse.
-- La titularidad del cliente puede cambiar sin mover esa operación de canal.
CREATE TABLE arm_cierres (
  pedido_id BIGINT PRIMARY KEY,
  cliente_id BIGINT NOT NULL UNIQUE,
  prospecto_id BIGINT NOT NULL UNIQUE,
  vendedor_tecnico_id BIGINT NULL CHECK (vendedor_tecnico_id IS NULL OR vendedor_tecnico_id>0),
  por_detalle TINYINT NOT NULL DEFAULT 0 CHECK (por_detalle IN (0,1)),
  captador ENUM('ARM_CAPTACION_DIGITAL') NOT NULL,
  canal ENUM('whatsapp','web') NOT NULL,
  origen ENUM('web','campana','referido','organico','otro') NOT NULL,
  origen_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  alta_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (prospecto_id,cliente_id,pedido_id)
    REFERENCES arm_oportunidades (prospecto_id,cliente_id,pedido_id)
) ENGINE=InnoDB;

-- Padrón humano validado por la fuente responsable del pase. Vacío por defecto.
CREATE TABLE arm_receptores (
  vendedor_id BIGINT PRIMARY KEY CHECK (vendedor_id>0),
  habilitado TINYINT NOT NULL CHECK (habilitado IN (0,1))
) ENGINE=InnoDB;

-- Sólo para la evidencia verificada por el responsable de conciliación y el flujo anterior.
-- El carrito no carga documentos ni convierte una línea en un pago.
CREATE TABLE arm_referencias_erp (
  definitivo_id BIGINT PRIMARY KEY CHECK (definitivo_id>0),
  prospecto_id BIGINT NOT NULL,
  cliente_id BIGINT NOT NULL,
  pedido_id BIGINT NOT NULL,
  UNIQUE (prospecto_id,cliente_id,pedido_id,definitivo_id),
  FOREIGN KEY (prospecto_id,cliente_id,pedido_id)
    REFERENCES arm_oportunidades (prospecto_id,cliente_id,pedido_id)
) ENGINE=InnoDB;

CREATE TABLE arm_primeras_compras (
  prospecto_id BIGINT NOT NULL,
  cliente_id BIGINT NOT NULL,
  pedido_id BIGINT NOT NULL,
  definitivo_id BIGINT NOT NULL CHECK (definitivo_id>0),
  revision BIGINT NOT NULL CHECK (revision>0),
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin UNIQUE NOT NULL,
  estado ENUM('comprobante','parcial','conciliado','revertido') NOT NULL,
  mercaderia_centavos_usd BIGINT NOT NULL CHECK (mercaderia_centavos_usd>=0),
  primera TINYINT NOT NULL CHECK (primera IN (0,1)),
  contado TINYINT NOT NULL CHECK (contado IN (0,1)),
  integro TINYINT NOT NULL CHECK (integro IN (0,1)),
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (prospecto_id,revision),
  CHECK (CHAR_LENGTH(TRIM(referencia))=32),
  FOREIGN KEY (prospecto_id,cliente_id,pedido_id,definitivo_id)
    REFERENCES arm_referencias_erp (prospecto_id,cliente_id,pedido_id,definitivo_id)
) ENGINE=InnoDB;

CREATE TABLE arm_pases (
  prospecto_id BIGINT NOT NULL,
  revision_pago BIGINT NOT NULL,
  revision BIGINT NOT NULL CHECK (revision>0),
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin UNIQUE NOT NULL,
  vendedor_id BIGINT NOT NULL CHECK (vendedor_id>0),
  cupo TINYINT NOT NULL CHECK (cupo IN (0,1)),
  aceptado TINYINT NOT NULL CHECK (aceptado IN (0,1)),
  historial_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  accion_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recepcion_conforme TINYINT NOT NULL CHECK (recepcion_conforme IN (0,1)),
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (prospecto_id,revision_pago,revision),
  FOREIGN KEY (prospecto_id,revision_pago) REFERENCES arm_primeras_compras (prospecto_id,revision),
  CHECK (CHAR_LENGTH(TRIM(referencia))=32 AND CHAR_LENGTH(TRIM(historial_ref))=32 AND CHAR_LENGTH(TRIM(accion_ref))=32),
  CHECK (aceptado=0 OR cupo=1)
) ENGINE=InnoDB;

-- Modo de referencia sin vendedor. El complemento técnico exige la lectura del ID del definitivo.
CREATE SQL SECURITY INVOKER VIEW arm_fuente_pedidos AS
 SELECT id,cliente_id,CAST(NULL AS SIGNED) AS vendedor_id FROM pedidos;

-- Un preliminar de invitado puede originar varios definitivos y cada uno reunir varios
-- renglones. Para esos cierres sólo vale el vínculo que completa el ERP en el detalle.
CREATE SQL SECURITY INVOKER VIEW arm_pedidos_definitivos AS
 SELECT DISTINCT d.id AS definitivo_id,z.prospecto_id,z.cliente_id,z.pedido_id
 FROM arm_cierres z
 JOIN pedido_preliminar_detalle l ON l.pedido_preliminar_id=z.pedido_id AND l.pedido_id>0
 JOIN arm_fuente_pedidos d ON d.id=l.pedido_id AND d.cliente_id=z.cliente_id
   AND d.vendedor_id <=> z.vendedor_tecnico_id
 WHERE z.por_detalle=1
 UNION ALL
 SELECT f.definitivo_id,f.prospecto_id,f.cliente_id,f.pedido_id
 FROM arm_referencias_erp f
 JOIN arm_cierres z ON z.pedido_id=f.pedido_id AND z.cliente_id=f.cliente_id AND z.prospecto_id=f.prospecto_id
 WHERE z.por_detalle=0;

-- El dictamen de pago anterior refiere a un documento. Nunca extenderlo al resto
-- de un pedido dividido sin que Administración concilie el conjunto.
CREATE SQL SECURITY INVOKER VIEW arm_resumen_detalle AS
 SELECT z.pedido_id,COUNT(l.id) AS lineas,COUNT(d.id) AS convertidas,
        COUNT(DISTINCT d.id) AS documentos,MIN(d.id) AS primero
 FROM arm_cierres z
 JOIN pedido_preliminar_detalle l ON l.pedido_preliminar_id=z.pedido_id
 LEFT JOIN arm_fuente_pedidos d ON d.id=l.pedido_id AND l.pedido_id>0
    AND d.cliente_id=z.cliente_id AND d.vendedor_id <=> z.vendedor_tecnico_id
 WHERE z.por_detalle=1 GROUP BY z.pedido_id;

-- Una nueva revisión de pago anula la validez del pase anterior sin borrar la evidencia.
CREATE SQL SECURITY INVOKER VIEW arm_estado_comercial AS
 SELECT o.serie,o.prospecto_id,o.comercio,o.canal,o.origen,o.origen_ref,o.captador,
        o.cliente_id,o.pedido_id,o.registro,p.definitivo_id,p.revision AS revision_pago,
        CASE
          WHEN o.solicitada=0 THEN 'prospecto'
          WHEN o.cliente_id IS NULL THEN 'alta_solicitada'
          WHEN o.pedido_id IS NULL THEN 'habilitada'
          WHEN p.revision IS NULL THEN 'pedido_preliminar'
          WHEN p.estado='revertido' THEN 'reversion'
          WHEN z.por_detalle=1 AND (r.pedido_id IS NULL OR r.lineas<>r.convertidas
             OR r.documentos<>1 OR r.primero<>p.definitivo_id) THEN 'pago_en_revision'
          WHEN z.pedido_id IS NULL OR d.id IS NULL OR p.estado<>'conciliado' OR p.primera<>1 OR p.contado<>1
               OR p.integro<>1 OR p.mercaderia_centavos_usd<20000 THEN 'pago_en_revision'
          WHEN a.revision IS NULL THEN 'paga'
          WHEN a.cupo=1 AND a.aceptado=1 AND v.id IS NOT NULL AND c.vendedor_id=a.vendedor_id
               AND z.pedido_id IS NOT NULL AND (z.vendedor_tecnico_id IS NULL
                 OR (z.vendedor_tecnico_id<>a.vendedor_id AND h.habilitado=1))
               THEN 'cartera'
          ELSE 'pase_pendiente'
        END AS etapa,
        a.vendedor_id AS receptor,a.recepcion_conforme
 FROM arm_oportunidades o
 LEFT JOIN arm_cierres z ON z.pedido_id=o.pedido_id AND z.cliente_id=o.cliente_id
 LEFT JOIN arm_resumen_detalle r ON r.pedido_id=o.pedido_id
 LEFT JOIN arm_primeras_compras p ON p.prospecto_id=o.prospecto_id
   AND p.revision=(SELECT MAX(pp.revision) FROM arm_primeras_compras pp WHERE pp.prospecto_id=o.prospecto_id)
 LEFT JOIN arm_fuente_pedidos d ON d.id=p.definitivo_id AND d.cliente_id=o.cliente_id
   AND d.vendedor_id <=> z.vendedor_tecnico_id
 LEFT JOIN arm_pases a ON a.prospecto_id=o.prospecto_id AND a.revision_pago=p.revision
   AND a.revision=(SELECT MAX(aa.revision) FROM arm_pases aa
      WHERE aa.prospecto_id=o.prospecto_id AND aa.revision_pago=p.revision)
 LEFT JOIN vendedores v ON v.id=a.vendedor_id
 LEFT JOIN arm_receptores h ON h.vendedor_id=a.vendedor_id
 LEFT JOIN clientes c ON c.id=o.cliente_id;

CREATE SQL SECURITY INVOKER VIEW arm_bandeja AS
 SELECT serie,prospecto_id,comercio,canal,origen,origen_ref,captador,cliente_id,pedido_id,registro,
        definitivo_id,revision_pago,etapa,
        (etapa IN ('paga','pase_pendiente','cartera')) AS convertido,
        CASE WHEN etapa='cartera' THEN receptor END AS vendedor_id,
        CASE etapa
          WHEN 'prospecto' THEN 'asesorar'
          WHEN 'alta_solicitada' THEN 'validar_alta'
          WHEN 'habilitada' THEN 'retomar_seleccion'
          WHEN 'pedido_preliminar' THEN 'verificar_pedido'
          WHEN 'pago_en_revision' THEN 'esperar_conciliacion'
          WHEN 'reversion' THEN 'revisar_reversion'
          WHEN 'paga' THEN 'coordinar_pase'
          WHEN 'pase_pendiente' THEN 'mantener_atencion'
          WHEN 'cartera' THEN IF(recepcion_conforme=1,'seguimiento_cartera','verificar_recepcion')
        END AS proxima_accion
 FROM arm_estado_comercial;
