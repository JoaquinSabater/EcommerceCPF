-- 1.5.8 · Exclusivamente después del alta de ensayo y en la copia aislada.
-- El estado es derivado. La tienda carece de permisos de padrón, dictamen y promoción.
DELIMITER $$
CREATE TABLE arm_validadores (
  usuario_id INT PRIMARY KEY CHECK (usuario_id>0),
  rol ENUM('administracion','ventas') NOT NULL,
  activo TINYINT NOT NULL CHECK (activo IN (0,1)),
  UNIQUE (usuario_id,rol)
) ENGINE=InnoDB$$

CREATE TABLE arm_validaciones (
  referencia CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  pedido_id BIGINT NOT NULL,
  revision BIGINT NOT NULL CHECK (revision>0),
  huella CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  usuario_id INT NOT NULL,
  rol ENUM('administracion','ventas') NOT NULL,
  decision ENUM('aprobar','observar','rechazar','revocar') NOT NULL,
  vence BIGINT NULL,
  registro TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (usuario_id,rol) REFERENCES arm_validadores(usuario_id,rol),
  FOREIGN KEY (pedido_id) REFERENCES arm_solicitudes(pedido_id),
  UNIQUE (pedido_id,revision,rol,decision),
  CHECK (CHAR_LENGTH(TRIM(referencia))=32 AND CHAR_LENGTH(TRIM(huella))=64),
  CHECK ((decision='aprobar' AND vence IS NOT NULL AND vence>0) OR (decision<>'aprobar' AND vence IS NULL))
) ENGINE=InnoDB$$

CREATE SQL SECURITY INVOKER VIEW arm_pendientes AS
 SELECT s.pedido_id,s.cliente_id,s.revision,s.huella,
   CASE
     WHEN MAX(d.decision='revocar')=1 THEN 'revocada'
     WHEN MAX(d.decision='rechazar')=1 THEN 'rechazada'
     WHEN MAX(d.decision='observar')=1 THEN 'observada'
     WHEN COUNT(DISTINCT IF(d.decision='aprobar' AND v.activo=1
       AND d.vence>UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000,d.rol,NULL))=2 THEN 'aprobado'
     ELSE 'pendiente'
   END AS estado
 FROM arm_solicitudes s
 LEFT JOIN arm_validaciones d ON d.pedido_id=s.pedido_id AND d.revision=s.revision AND d.huella=s.huella
 LEFT JOIN arm_validadores v ON v.usuario_id=d.usuario_id AND v.rol=d.rol
 GROUP BY s.pedido_id,s.cliente_id,s.revision,s.huella$$

-- Se bloquea la misma solicitud para decidir, habilitar y emitir. La vista es informativa.
-- Relectura de la autorización y de los importes en el momento de la escritura.
CREATE PROCEDURE arm158_control(IN p_pedido BIGINT, IN p_cliente BIGINT, IN p_vendedor BIGINT)
 SQL SECURITY INVOKER
BEGIN
  DECLARE valido BIGINT DEFAULT 0;
  DECLARE total BIGINT DEFAULT 0;
  DECLARE votos INT DEFAULT 0;
  DECLARE vetos INT DEFAULT 0;
  DECLARE lineas INT DEFAULT 0;
  DECLARE codigos INT DEFAULT 0;
  DECLARE importes DECIMAL(25,4) DEFAULT 0;
  DECLARE faltas INT DEFAULT 0;
  DECLARE ahora BIGINT;
  DECLARE lista MEDIUMTEXT;
  SELECT s.pedido_id,s.total_centavos INTO valido,total FROM arm_solicitudes s
    JOIN pedido_preliminar p ON p.id=s.pedido_id AND p.cliente_id=s.cliente_id AND p.vendedor_id=s.vendedor_id
    JOIN carrito_invitado_tecnico t ON t.id=1 AND t.activo=1 AND t.vendedor_id=s.vendedor_id
    JOIN vendedores v ON v.id=t.vendedor_id AND v.excluir_informes=1
      AND BINARY CONVERT(v.nombre USING utf8mb4)=BINARY CONVERT('ARM – Captación Digital' USING utf8mb4)
    WHERE s.pedido_id=p_pedido AND s.cliente_id=p_cliente AND s.vendedor_id=p_vendedor FOR UPDATE;
  IF valido=0 OR total IS NULL OR total<20000 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Solicitud o canal incompatible';
  END IF;
  SET ahora=FLOOR(UNIX_TIMESTAMP(SYSDATE(3))*1000);
  SELECT COUNT(DISTINCT IF(d.decision='aprobar' AND v.activo=1 AND d.vence>ahora,d.rol,NULL)),
         COUNT(IF(d.decision<>'aprobar',1,NULL)) INTO votos,vetos
    FROM arm_validaciones d JOIN arm_validadores v ON v.usuario_id=d.usuario_id AND v.rol=d.rol
    JOIN arm_solicitudes s ON s.pedido_id=d.pedido_id AND s.revision=d.revision AND s.huella=d.huella
    WHERE d.pedido_id=p_pedido FOR SHARE;
  IF votos<>2 OR vetos<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Faltan dos aprobaciones vigentes'; END IF;
  SELECT filasJson INTO lista FROM carrito_invitado_publicacion WHERE id=1 AND estado='activa'
    AND comprobada<=ahora AND comprobada+7200000>ahora AND (vence IS NULL OR vence>ahora)
    AND (venceEn IS NULL OR venceEn>ahora) AND SHA2(filasJson,256)=shaFilas AND JSON_VALID(filasJson)
    AND JSON_LENGTH(filasJson)=cantidad FOR SHARE;
  IF lista IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Lista pendiente de verificacion'; END IF;
  SELECT COUNT(*),COUNT(DISTINCT d.articulo_codigo_interno),SUM(d.cantidad_solicitada*d.precio_unitario*100),
    SUM(IF(d.cantidad_solicitada>0 AND d.precio_unitario>0 AND d.precio_unitario=a.precio_venta
      AND d.precio_unitario*100=l.centavos AND l.minimo=IF(i.de_a_10=1,10,1)
      AND MOD(d.cantidad_solicitada,l.minimo)=0 AND i.disponible=1 AND a.es_pesificado=0
      AND a.ubicacion<>'SIN STOCK' AND s.categoria_principal_id=1 AND COALESCE(f.contenido_especial,0)=0
      AND calcular_stock_fisico(a.codigo_interno)-calcular_stock_comprometido(a.codigo_interno)>=d.cantidad_solicitada,0,1))
    INTO lineas,codigos,importes,faltas
    FROM pedido_preliminar_detalle d
    LEFT JOIN articulos a ON a.codigo_interno=d.articulo_codigo_interno
    LEFT JOIN items i ON i.id=a.item_id
    LEFT JOIN subcategorias s ON s.id=i.subcategoria_id
    LEFT JOIN item_detalle f ON f.item_id=a.item_id
    LEFT JOIN JSON_TABLE(lista,'$[*]' COLUMNS (sku VARCHAR(30) PATH '$.sku',
      centavos INT PATH '$.centavos',minimo INT PATH '$.minimo')) l
      ON CAST(l.sku AS BINARY)=CAST(d.articulo_codigo_interno AS BINARY)
    WHERE d.pedido_preliminar_id=p_pedido FOR SHARE OF d,a,i,s,f;
  IF lineas<1 OR lineas>250 OR lineas<>codigos OR NOT (importes <=> total) OR faltas<>0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Revisar precio, lote, total o disponibilidad';
  END IF;
END$$

-- La cuenta SQL de cada validador de la réplica debe ser individual. Sólo el banco
-- descartable de pruebas simula usuarios en la conexión común de su motor.
CREATE TRIGGER arm158_validacion_i BEFORE INSERT ON arm_validaciones FOR EACH ROW
BEGIN
  DECLARE ok BIGINT DEFAULT 0;
  IF DATABASE()='cpf_carrito_ensayo' AND BINARY SUBSTRING_INDEX(SESSION_USER(),'@',1)<>BINARY CONCAT('arm158_u_',NEW.usuario_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Identidad de la sesion incompatible';
  END IF;
  SELECT s.pedido_id INTO ok FROM arm_solicitudes s
    JOIN arm_validadores v ON v.usuario_id=NEW.usuario_id AND v.rol=NEW.rol AND v.activo=1
    WHERE s.pedido_id=NEW.pedido_id AND s.revision=NEW.revision AND s.huella=NEW.huella FOR UPDATE;
  IF ok=0 OR (NEW.decision='aprobar' AND NEW.vence<=UNIX_TIMESTAMP(SYSDATE(3))*1000)
    OR EXISTS(SELECT 1 FROM pedidos WHERE pedido_preliminar_id=NEW.pedido_id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Dictamen incompatible, vencido o posterior a la emision';
  END IF;
  SET NEW.registro=CURRENT_TIMESTAMP(3);
END$$
CREATE TRIGGER arm158_validacion_u BEFORE UPDATE ON arm_validaciones FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='El historial no admite modificaciones'$$
CREATE TRIGGER arm158_validacion_d BEFORE DELETE ON arm_validaciones FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='El historial no admite borrados'$$

-- La solicitud se agrega al final de la transacción del carrito. Su instantánea
-- y el detalle quedan fijos. Una corrección se vuelve a presentar por separado.
CREATE TRIGGER arm158_ficha_i BEFORE INSERT ON arm_solicitudes FOR EACH ROW
BEGIN
  DECLARE ok BIGINT DEFAULT 0;
  SELECT p.id INTO ok FROM pedido_preliminar p
    JOIN clientes c ON c.id=p.cliente_id AND c.vendedor_id=p.vendedor_id
    JOIN carrito_invitado_tecnico t ON t.vendedor_id=c.vendedor_id AND t.id=1 AND t.activo=1
    WHERE p.id=NEW.pedido_id AND c.id=NEW.cliente_id AND c.habilitado=0 AND c.vendedor_id=NEW.vendedor_id
      AND c.prospecto_id=NEW.prospecto_id AND c.razon_social=JSON_UNQUOTE(JSON_EXTRACT(NEW.ficha,'$.business'))
      AND c.cuit_dni=JSON_UNQUOTE(JSON_EXTRACT(NEW.ficha,'$.cuit')) AND c.email=JSON_UNQUOTE(JSON_EXTRACT(NEW.ficha,'$.email'))
      AND c.telefono=JSON_UNQUOTE(JSON_EXTRACT(NEW.ficha,'$.phone'))
      AND NOT EXISTS(SELECT 1 FROM pedidos WHERE cliente_id=c.id) FOR SHARE;
  IF ok=0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Cliente o preliminar incompatible con la ficha'; END IF;
END$$
CREATE TRIGGER arm158_ficha_u BEFORE UPDATE ON arm_solicitudes FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Ficha y pedido congelados'$$
CREATE TRIGGER arm158_ficha_d BEFORE DELETE ON arm_solicitudes FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Solicitud protegida'$$
CREATE TRIGGER arm158_preliminar_i BEFORE INSERT ON pedido_preliminar FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes s JOIN clientes c ON c.id=s.cliente_id
     WHERE s.cliente_id=NEW.cliente_id AND c.vendedor_id=s.vendedor_id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Primera compra en curso';
  END IF;
END$$
CREATE TRIGGER arm158_preliminar_u BEFORE UPDATE ON pedido_preliminar FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id IN (OLD.id,NEW.id)
    OR (cliente_id=NEW.cliente_id AND NOT (NEW.cliente_id <=> OLD.cliente_id)) FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preliminar protegido';
  END IF;
END$$
CREATE TRIGGER arm158_preliminar_d BEFORE DELETE ON pedido_preliminar FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id=OLD.id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Preliminar protegido';
  END IF;
END$$
CREATE TRIGGER arm158_detalle_i BEFORE INSERT ON pedido_preliminar_detalle FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id=NEW.pedido_preliminar_id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Detalle protegido';
  END IF;
END$$
CREATE TRIGGER arm158_detalle_u BEFORE UPDATE ON pedido_preliminar_detalle FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id IN (OLD.pedido_preliminar_id,NEW.pedido_preliminar_id) FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Detalle protegido';
  END IF;
END$$
CREATE TRIGGER arm158_detalle_d BEFORE DELETE ON pedido_preliminar_detalle FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id=OLD.pedido_preliminar_id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Detalle protegido';
  END IF;
END$$

CREATE TRIGGER arm158_cliente_u BEFORE UPDATE ON clientes FOR EACH ROW
BEGIN
  DECLARE origen BIGINT DEFAULT NULL;
  SELECT pedido_id INTO origen FROM arm_solicitudes WHERE cliente_id=OLD.id FOR UPDATE;
  IF origen IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pedidos WHERE pedido_preliminar_id=origen AND cliente_id=OLD.id FOR SHARE) THEN
    IF NOT (NEW.id <=> OLD.id AND NEW.prospecto_id <=> OLD.prospecto_id AND NEW.vendedor_id <=> OLD.vendedor_id
      AND BINARY NEW.razon_social <=> BINARY OLD.razon_social AND BINARY NEW.cuit_dni <=> BINARY OLD.cuit_dni
      AND BINARY NEW.email <=> BINARY OLD.email AND BINARY NEW.telefono <=> BINARY OLD.telefono)
      OR NEW.habilitado IS NULL OR NEW.habilitado NOT IN(0,1) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Cliente pendiente protegido';
    END IF;
    IF NEW.habilitado=1 THEN CALL arm158_control(origen,OLD.id,OLD.vendedor_id); END IF;
  END IF;
END$$
CREATE TRIGGER arm158_cliente_d BEFORE DELETE ON clientes FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE cliente_id=OLD.id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Conservar el cliente vinculado a la solicitud';
  END IF;
END$$

-- Para este canal no se admite un definitivo sin el origen exacto. Tras el pase
-- a cartera, los siguientes pedidos del vendedor humano mantienen su circuito.
CREATE TRIGGER arm158_pedido_i BEFORE INSERT ON pedidos FOR EACH ROW
BEGIN
  DECLARE origen BIGINT DEFAULT NULL;
  SELECT s.pedido_id INTO origen FROM arm_solicitudes s JOIN clientes c ON c.id=s.cliente_id
    WHERE s.cliente_id=NEW.cliente_id AND c.vendedor_id=s.vendedor_id FOR UPDATE;
  IF origen IS NOT NULL OR EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id=NEW.pedido_preliminar_id FOR SHARE)
    OR EXISTS(SELECT 1 FROM carrito_invitado_tecnico WHERE vendedor_id=NEW.vendedor_id FOR SHARE) THEN
    IF origen IS NULL OR NOT (origen <=> NEW.pedido_preliminar_id) OR NEW.remito_id IS NOT NULL OR
       NOT EXISTS(SELECT 1 FROM clientes WHERE id=NEW.cliente_id AND habilitado=1 AND vendedor_id=NEW.vendedor_id FOR SHARE) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Definitivo sin origen o sin alta';
    END IF;
    CALL arm158_control(origen,NEW.cliente_id,NEW.vendedor_id);
  END IF;
END$$
CREATE TRIGGER arm158_pedido_u BEFORE UPDATE ON pedidos FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id IN (OLD.pedido_preliminar_id,NEW.pedido_preliminar_id)
    OR cliente_id IN (OLD.cliente_id,NEW.cliente_id) FOR SHARE)
    OR EXISTS(SELECT 1 FROM carrito_invitado_tecnico WHERE vendedor_id IN (OLD.vendedor_id,NEW.vendedor_id) FOR SHARE) THEN
    IF NOT (OLD.id <=> NEW.id AND OLD.cliente_id <=> NEW.cliente_id AND OLD.vendedor_id <=> NEW.vendedor_id
      AND OLD.pedido_preliminar_id <=> NEW.pedido_preliminar_id) OR (NEW.remito_id IS NOT NULL AND
      NOT EXISTS(SELECT 1 FROM remitos WHERE id=NEW.remito_id AND cliente_id=NEW.cliente_id AND pedido_id=NEW.id FOR SHARE)) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='No se puede reasignar el origen del pedido';
    END IF;
  END IF;
END$$
CREATE TRIGGER arm158_pedido_d BEFORE DELETE ON pedidos FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE pedido_id=OLD.pedido_preliminar_id FOR SHARE) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Conservar el definitivo de la solicitud';
  END IF;
END$$
-- La conversión la inicia un operador de la réplica. La relación de origen queda
-- en la misma transacción. Las recompras sin ese origen conservan su circuito.
CREATE TRIGGER arm158_pedido_a AFTER INSERT ON pedidos FOR EACH ROW
BEGIN
  IF NEW.pedido_preliminar_id IS NOT NULL THEN
    INSERT INTO arm_pedidos_definitivos(definitivo_id,prospecto_id,cliente_id,pedido_id)
      SELECT NEW.id,prospecto_id,cliente_id,pedido_id FROM arm_solicitudes
      WHERE pedido_id=NEW.pedido_preliminar_id AND cliente_id=NEW.cliente_id AND vendedor_id=NEW.vendedor_id;
  END IF;
END$$
CREATE TRIGGER arm158_remito_i BEFORE INSERT ON remitos FOR EACH ROW
BEGIN
  IF EXISTS(SELECT 1 FROM arm_solicitudes WHERE cliente_id=NEW.cliente_id FOR SHARE)
    OR EXISTS(SELECT 1 FROM pedidos p JOIN arm_solicitudes s ON s.pedido_id=p.pedido_preliminar_id WHERE p.id=NEW.pedido_id FOR SHARE) THEN
    IF NOT EXISTS(SELECT 1 FROM pedidos WHERE id=NEW.pedido_id AND cliente_id=NEW.cliente_id FOR SHARE) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Remito sin definitivo del cliente';
    END IF;
  END IF;
END$$
CREATE TRIGGER arm158_remito_u BEFORE UPDATE ON remitos FOR EACH ROW
BEGIN
  IF NOT (NEW.id <=> OLD.id AND NEW.pedido_id <=> OLD.pedido_id AND NEW.cliente_id <=> OLD.cliente_id)
    AND (EXISTS(SELECT 1 FROM arm_solicitudes WHERE cliente_id IN (OLD.cliente_id,NEW.cliente_id) FOR SHARE)
      OR EXISTS(SELECT 1 FROM pedidos p JOIN arm_solicitudes s ON s.pedido_id=p.pedido_preliminar_id
        WHERE p.id IN (OLD.pedido_id,NEW.pedido_id) FOR SHARE)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='No se puede reasignar un remito';
  END IF;
END$$
DELIMITER ;
