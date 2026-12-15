-- 1.5.5 · Tabla nueva sólo en la base temporal sin red del piloto.
-- La intención no se expone al navegador. Única por versión del borrador.
CREATE TABLE carrito_wa_borradores (
  serie CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  titular CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  enlace CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  estado JSON NOT NULL
) ENGINE=InnoDB;
