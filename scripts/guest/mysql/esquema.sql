-- Carrito invitado · 1.0 · Dirección / Tecnología · 14/12/2026. Solo datos sintéticos.
CREATE TABLE clientes (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  habilitado TINYINT NOT NULL,
  razon_social VARCHAR(80) NOT NULL,
  Distribuidor TINYINT NOT NULL DEFAULT 0,
  contenidoEspecial TINYINT NOT NULL DEFAULT 0,
  vendedor_id INT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE clientes_auth (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT NOT NULL,
  promocion_pedidos_count INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE promociones (
  id INT NOT NULL PRIMARY KEY,
  activa TINYINT NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  descuento_percent DECIMAL(6,2) NOT NULL,
  max_pedidos_por_cliente INT NOT NULL
) ENGINE=InnoDB;

CREATE TABLE vendedores (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB;
-- El ERP aporta esta estructura. El instalador de la tienda sólo la consulta.
CREATE TABLE pedidos (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,cliente_id INT NOT NULL,remito_id INT,estado VARCHAR(32) NULL,
  vendedor_id INT NOT NULL DEFAULT 1,armador_id INT,controlador_id INT,consolidado_id INT,fecha_creacion DATETIME
) ENGINE=InnoDB;
CREATE TABLE remitos (
  id INT NOT NULL PRIMARY KEY,
  pedido_id INT,
  cliente_id INT NOT NULL,
  tipo_remito VARCHAR(20),
  estado VARCHAR(24)
) ENGINE=InnoDB;

CREATE TABLE marcas (id INT PRIMARY KEY, nombre VARCHAR(80) NOT NULL) ENGINE=InnoDB;
CREATE TABLE categorias_principales (id INT PRIMARY KEY, nombre VARCHAR(80) NOT NULL) ENGINE=InnoDB;
CREATE TABLE subcategorias (
  id INT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  categoria_principal_id INT NOT NULL,
  FOREIGN KEY (categoria_principal_id) REFERENCES categorias_principales(id)
) ENGINE=InnoDB;

CREATE TABLE items (
  id INT NOT NULL PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  subcategoria_id INT NOT NULL,
  de_a_10 TINYINT NOT NULL,
  disponible TINYINT NOT NULL,
  club_sub_dolar TINYINT NOT NULL DEFAULT 0,
  FOREIGN KEY (subcategoria_id) REFERENCES subcategorias(id)
) ENGINE=InnoDB;

CREATE TABLE articulos (
  codigo_interno VARCHAR(30) NOT NULL PRIMARY KEY,
  marca_id INT NOT NULL DEFAULT 1,
  code VARCHAR(32) DEFAULT NULL,
  stock_actual INT DEFAULT 0,
  precio_pesos DECIMAL(12,2) NOT NULL DEFAULT 0,
  modelo VARCHAR(80) NOT NULL,
  item_id INT NOT NULL,
  precio_venta DECIMAL(12,4) NOT NULL,
  ubicacion VARCHAR(20) NOT NULL,
  es_pesificado TINYINT NOT NULL,
  FOREIGN KEY (item_id) REFERENCES items(id)
) ENGINE=InnoDB;

CREATE TABLE item_detalle (
  item_id INT NOT NULL PRIMARY KEY,
  contenido_especial TINYINT NOT NULL DEFAULT 0,
  foto_portada VARCHAR(255),
  foto1_url VARCHAR(255),
  descripcion VARCHAR(255),
  categoria_best_sellers TINYINT NOT NULL DEFAULT 0,
  categoria_magsafe TINYINT NOT NULL DEFAULT 0,
  categoria_ofertas TINYINT NOT NULL DEFAULT 0,
  categoria_iphone TINYINT NOT NULL DEFAULT 0,
  categoria_nuevos_ingresos TINYINT NOT NULL DEFAULT 0,
  FOREIGN KEY (item_id) REFERENCES items(id)
) ENGINE=InnoDB;

CREATE TABLE ensayo_stock (
  sku VARCHAR(30) NOT NULL PRIMARY KEY,
  fisico INT NOT NULL,
  comprometido INT NOT NULL
) ENGINE=InnoDB;

CREATE FUNCTION calcular_stock_fisico(p_sku VARCHAR(30)) RETURNS INT
READS SQL DATA SQL SECURITY INVOKER
RETURN (SELECT fisico FROM ensayo_stock WHERE sku=p_sku);

CREATE FUNCTION calcular_stock_comprometido(p_sku VARCHAR(30)) RETURNS INT
READS SQL DATA SQL SECURITY INVOKER
RETURN (SELECT comprometido FROM ensayo_stock WHERE sku=p_sku);

CREATE TABLE pedido_preliminar (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cliente_id INT NOT NULL,
  vendedor_id INT NOT NULL,
  prospecto_id INT NULL,
  observaciones_generales VARCHAR(180),
  FOREIGN KEY (cliente_id) REFERENCES clientes(id)
) ENGINE=InnoDB;

-- Permite forzar el fallo de una línea si se retira su SKU de ensayo_admisibles.
CREATE TABLE ensayo_admisibles (sku VARCHAR(30) NOT NULL PRIMARY KEY) ENGINE=InnoDB;

CREATE TABLE pedido_preliminar_detalle (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  pedido_preliminar_id BIGINT NOT NULL,
  pedido_id BIGINT NULL,
  INDEX (pedido_preliminar_id,pedido_id),
  articulo_codigo_interno VARCHAR(30) NOT NULL,
  cantidad_solicitada INT NOT NULL,
  precio_unitario DECIMAL(12,4) NOT NULL,
  FOREIGN KEY (pedido_preliminar_id) REFERENCES pedido_preliminar(id),
  FOREIGN KEY (articulo_codigo_interno) REFERENCES ensayo_admisibles(sku)
) ENGINE=InnoDB;

CREATE TABLE pedido_preliminar_detalle_sugerencias (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  pedido_preliminar_detalle_id BIGINT NOT NULL,
  sugerencia VARCHAR(100),
  FOREIGN KEY (pedido_preliminar_detalle_id) REFERENCES pedido_preliminar_detalle(id)
) ENGINE=InnoDB;

INSERT INTO clientes (id,habilitado,razon_social,vendedor_id) VALUES
(37,1,'Prueba inicial',1),(38,1,'Prueba habitual',1),(39,0,'Prueba suspendida',1),(40,1,'Administrador',1);
INSERT INTO clientes_auth(cliente_id) VALUES (37),(38);
INSERT INTO vendedores VALUES (1),(2);
INSERT INTO pedidos (id,cliente_id,remito_id) VALUES (801,38,701);
INSERT INTO remitos VALUES (701,801,38,'normal','entregado');
INSERT INTO marcas VALUES (1,'Marca Uno'),(2,'Marca Dos');
INSERT INTO categorias_principales VALUES (1,'Accesorios'),(2,'Repuestos'),(3,'Otros');
INSERT INTO subcategorias VALUES (5,'Fundas',1),(6,'Protectores',1);
INSERT INTO items (id,nombre,subcategoria_id,de_a_10,disponible) VALUES
 (1,'Funda transparente',5,0,1),(2,'Funda de silicona',5,0,1),
 (3,'Protector de cámara',6,0,1),(4,'Protector por diez',6,1,1),
 (5,'Funda reservada',5,0,1),(6,'Funda agotada',5,0,1),
 (7,'Funda en pesos',5,0,1),(8,'Funda inactiva',5,0,0);
INSERT INTO articulos (codigo_interno,modelo,item_id,precio_venta,ubicacion,es_pesificado,marca_id,stock_actual,code) VALUES
 ('TEST0001','X1',1,0.75,'SALA',0,1,502,'PR01'),
 ('TEST0002','X2',2,0.95,'SALA',0,2,502,'PR02'),
 ('TEST0003','X3',3,2.00,'SALA',0,1,502,'PR03'),
 ('TEST0004','X4',4,1.00,'SALA',0,2,502,'PR04'),
 ('TEST0005','X5',5,2.00,'SALA',0,1,502,'PR05'),
 ('TEST0006','X6',6,2.00,'SALA',0,1,2,'PR06'),
 ('TEST0007','X7',7,2.00,'SALA',1,1,502,'PR07'),
 ('TEST0008','X8',8,2.00,'SALA',0,1,502,'PR08');
INSERT INTO item_detalle (item_id,contenido_especial,foto_portada,foto1_url,descripcion)
 SELECT id,IF(id=5,1,0),'',CONCAT('productos/',id,'/portada/muestra_',id),nombre FROM items;
INSERT INTO ensayo_stock SELECT codigo_interno,stock_actual,2 FROM articulos;
INSERT INTO ensayo_admisibles SELECT codigo_interno FROM articulos;
