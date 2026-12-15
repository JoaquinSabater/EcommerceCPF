-- 1.5.7 · Sólo para la réplica técnica nueva, después de arm156/oportunidad.sql.
-- Usar una conexión de preparación. La aplicación no administra estas definiciones.
CREATE OR REPLACE SQL SECURITY INVOKER VIEW arm_fuente_pedidos AS
 SELECT id,cliente_id,vendedor_id FROM pedidos;

-- Historial del responsable de verificar la intervención. La tienda no lo escribe.
CREATE TABLE arm_clasificaciones (
  definitivo_id BIGINT NOT NULL,
  revision BIGINT NOT NULL CHECK (revision>0),
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  ejecucion ENUM('autonoma','operativa','asistida','conflicto') NOT NULL,
  PRIMARY KEY (definitivo_id,revision),
  CHECK (CHAR_LENGTH(TRIM(referencia))=32),
  FOREIGN KEY (definitivo_id) REFERENCES arm_pedidos_definitivos(definitivo_id)
) ENGINE=InnoDB;

-- El criterio de ensayo separa la ayuda operativa del trabajo comercial.
-- Nunca sugerir un beneficiario a partir de la titularidad de la cuenta.
CREATE SQL SECURITY INVOKER VIEW arm_atribucion_primera AS
 SELECT z.pedido_id,z.prospecto_id,z.cliente_id,z.captador,z.origen,z.canal,z.origen_ref,
        z.vendedor_tecnico_id,f.definitivo_id,k.ejecucion,k.revision AS revision_clasificacion,
        b.revision_pago,CAST(NULL AS SIGNED) AS vendedor_comisionable_id,
        CASE WHEN b.convertido=1 AND b.definitivo_id=f.definitivo_id AND t.id=1
                  AND k.ejecucion IN ('autonoma','operativa') THEN 'digital'
             ELSE 'pendiente' END AS atribucion
 FROM arm_cierres z
 LEFT JOIN arm_bandeja b ON b.pedido_id=z.pedido_id AND b.cliente_id=z.cliente_id
 LEFT JOIN arm_pedidos_definitivos f ON f.pedido_id=z.pedido_id AND f.cliente_id=z.cliente_id
 LEFT JOIN carrito_invitado_tecnico t ON t.vendedor_id=z.vendedor_tecnico_id
 LEFT JOIN arm_clasificaciones k ON k.definitivo_id=f.definitivo_id AND
      k.revision=(SELECT MAX(r.revision) FROM arm_clasificaciones r WHERE r.definitivo_id=f.definitivo_id)
 WHERE z.vendedor_tecnico_id IS NOT NULL;

-- Una línea por documento e imputación, jamás una cabecera repetida por cliente.
-- Referencia única por movimiento en origen. Las rectificaciones llevan otra referencia.
CREATE TABLE arm_aplicaciones (
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  documento CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  definitivo_id BIGINT NOT NULL,
  tipo ENUM('despacho','devolucion','imputacion','flete','percepcion','reversion') NOT NULL,
  centavos_usd BIGINT NOT NULL CHECK (centavos_usd>0),
  CHECK (CHAR_LENGTH(TRIM(referencia))=32 AND CHAR_LENGTH(TRIM(documento))=32),
  FOREIGN KEY (definitivo_id) REFERENCES arm_pedidos_definitivos(definitivo_id)
) ENGINE=InnoDB;

CREATE SQL SECURITY INVOKER VIEW arm_movimientos_primera AS
 SELECT m.referencia,m.documento,m.definitivo_id,m.tipo,m.centavos_usd,
        a.captador,a.vendedor_tecnico_id,a.vendedor_comisionable_id,
        COALESCE(a.atribucion,'pendiente') AS atribucion
 FROM arm_aplicaciones m LEFT JOIN arm_atribucion_primera a ON a.definitivo_id=m.definitivo_id;
