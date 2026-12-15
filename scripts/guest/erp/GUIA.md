# Carrito y ERP · Guía de ensayo

**Versión 1.4.0-rc.5 · 15/12/2026 · Responsables del ensayo · ERP y tienda**

Último cambio — El catálogo ahora usa el rubro y la subcategoría del ERP. La revisión conserva el nombre comercial completo aun cuando falte la ficha en la pantalla. No hace falta instalar el código PHP de Sistema para reproducir el circuito ficticio.

## 1. Ensayo reproducible

Trabajá en una copia privada de la tienda sin archivos de entorno, credenciales, servicios externos ni acceso a producción. Usá Node 24, dependencias del archivo pnpm-lock.yaml, Python 3.9 o posterior, OpenSSL, MySQL 8.4 de prueba, Playwright y Chrome. Definí MYSQL_TEST_HOME como la carpeta de la distribución que contiene bin/mysqld. Si Chrome no está en la ubicación por defecto de macOS, indicá CHROME_TEST_PATH. El entorno debe admitir sockets Unix. Desde la raíz de la copia ejecutá

~~~sh
node scripts/guest/erp/ensayar.cjs
~~~

El comando usa datos sintéticos, crea y descarta las bases locales y prueba el carrito por HTTPS local. La compilación de prueba sustituye el adaptador MySQL y responde 404 en dos rutas ajenas al circuito. No reutilices la compilación de laboratorio. El caso de 20 referencias cambia 81 unidades por 83 y USD 200 por USD 205. La prueba de navegador verifica un pedido de 300 unidades por USD 245. Son dos escenarios independientes.

La [referencia del catálogo](CATALOGO_ERP.md) explica qué identifica una variante. En la prueba de MySQL, dos códigos del mismo diseño suman USD 200. Verificá que cambiar la marca por otra con idéntico nombre obligue a revisar de nuevo y que un cambio de rubro bloquee la confirmación. En el navegador buscá `74 Silky`, `Samsung A03S`, `Apple iPhone 15` y el código `TEST0002`. Compará los nombres y códigos de la selección con los de la revisión, incluso cuando una ficha deje de estar en pantalla.

## 2. Cotejo con la estructura del ERP

No importes un volcado completo en una base existente. Verificá que la réplica descartable no tenga disparadores y que las funciones `calcular_stock_fisico` y `calcular_stock_comprometido` estén definidas y revisadas. Una sentencia `DROP FUNCTION` no crea una función. El ensayo automático utiliza sus propias funciones ficticias.

En la réplica verificá `subcategorias.categoria_principal_id` y `categorias_principales.id`. Solo entra el rubro 1 (Accesorios). Comprobá si hay variantes válidas con marca, modelo o subcategoría vacíos, identificadores nulos o sin valor positivo, o varias fichas por ítem. El piloto omite esos casos hasta aclararlos. Registrá cuántos SKU quedan afuera por cada motivo. No infieras una marca genérica ni habilites rubros adicionales al probar.

Usá exclusivamente una instancia desechable sin red, eventos, integraciones ni disparadores. Reconstruí la estructura con registros ficticios, relaciones e índices, sin archivos de pedidos ni configuración original. La base del ensayo manual se debe llamar `cpf_carrito_ensayo`. El usuario local de instalación se configura con `GUEST_TEST_SOCKET` absoluto, `GUEST_TEST_USER` y, si corresponde, `GUEST_TEST_PASSWORD` externa. Nunca reutilices usuarios de producción. El usuario de verificación debe poder ver todas las tablas, rutinas y disparadores de esa copia.

~~~sh
node scripts/guest/erp/instalar.cjs --verificar
node scripts/guest/erp/instalar.cjs --instalar
~~~

La primera orden consulta metadatos sin escribir. Si informa diferencias, detené la preparación y cotejá los nombres, tipos, índices y funciones con el esquema original. La segunda crea exclusivamente los objetos del ensayo. Conserva los acuses compatibles de la rc.3 o los crea si faltan. No se admite reinstalar sobre los demás objetos. MySQL puede confirmar cada instrucción de estructura por separado. Si se interrumpe, usá otra copia limpia.

- `carrito_invitado_lista_arm` lee una única publicación local. La tienda toma `articulos.precio_venta` y la disponibilidad física menos la comprometida. Solamente muestra artículos que coincidan con precio y presentación de la lista. Un cambio de edición entre revisión y confirmación invalida la conformidad anterior.
- `carrito_invitado_habilitacion` cruza decisiones vigentes con cuenta habilitada, identidad única, vendedor y condiciones de lista general. Para recompra exige la decisión de pago conciliado y la relación bilateral de pedido y remito normal entregado del mismo cliente. Un remito, el teléfono o un saldo por sí solos son insuficientes. Si hay historial ambiguo se retiene la operación.
- El piloto graba solo `pedido_preliminar`, sus detalles y el acuse en una misma transacción. No dar permisos de escritura sobre precios, habilitaciones ni publicaciones a la cuenta de la tienda. Mantener separados el instalador, los importadores y la tienda. Validar en la copia los permisos de lectura, bloqueo e inserción según cada rol.

## 3. Precios y autorizaciones de ensayo

Seguí [la guía de publicación](LISTA.md). Usá solo datos ficticios para el ensayo automático. Cualquier identificador de una publicación autorizada se configura fuera de Git. La carga es puntual. No hay sincronización instalada. Refrescá el corte desde la fuente cada 15 minutos durante la prueba prolongada y ante bloqueos, sin modificar los sellos de tiempo.

`dictamen.cjs` acepta una única decisión por entrada estándar, con identificación numérica y una revisión estrictamente creciente por cuenta. El registro proviene del ERP o de Administración. La prueba automática usa `scripts/guest/mysql/lista.cjs` para generar casos ficticios. No uses el generador para autorizar clientes. Para probar la entrada del importador en una copia que tenga exclusivamente los clientes sintéticos 37 y 38, usá

~~~sh
node -e 'process.stdout.write(JSON.stringify(require("./scripts/guest/mysql/lista.cjs").decision(37,1)))' | node scripts/guest/erp/dictamen.cjs
printf '%s' '{"cliente_id":37,"revision":2,"revocar":true}' | node scripts/guest/erp/dictamen.cjs
~~~

| Campos del registro | Control |
|---|---|
| cliente_id, auth_id, vendedor_id | Identificadores positivos. Deben coincidir con las relaciones actuales del ERP. |
| revision, referencia | Revisión positiva ascendente y referencia opaca única de 8 a 64 caracteres alfanuméricos, guion o guion bajo. No adjuntar documentos ni datos personales. |
| alta_verificada, condiciones_verificadas | Ambas en 1 solo con alta autorizada y condiciones de lista general al contado verificadas. Sin descuentos, crédito ni excepciones automáticas. |
| recompra_verificada | 0 para primera compra verificada, 1 para recompra acreditada, null para historial sin resolver. |
| pago_conciliado, remito_id | Primera compra 0 y null. Recompra 1 y remito vinculado a un pedido con pago íntegro imputado, conciliado y sin reversión. Esta verificación la aporta el responsable de la fuente. |
| comprobada, vence | Milisegundos Unix desde la verificación hasta su vencimiento. Límite conservador de dos horas para este ensayo. Revocar inmediatamente ante cualquier cambio. |

La revisión nueva inválida identificable deja la cuenta retenida aunque la anterior fuese válida. Una revocación que llega antes de la primera habilitación se conserva. El código 2 indica retención. El código 1 indica que no se confirmó la actualización. En ese caso suspendé la prueba y verificá la fuente. Un fallo de conexión no garantiza que se haya registrado el bloqueo.

## 4. Qué requiere validación de los equipos de ERP y tienda

1. Verificar el mapeo en una réplica saneada. El comprobador identifica nombres y requisitos mínimos, pero no prueba la semántica de las funciones. Confirmar en particular qué significa el estado de remito, cómo se acredita y revierte un pago, cómo se acredita la identidad comercial entre varias cuentas, cuándo está operativo un vendedor y qué condiciones de precio se aplican. La entrada de autorizaciones es manual en esta versión. Ninguna ausencia equivale a una primera compra.
2. Verificar que el stock vendible del depósito habilitado descuente comprometido y excluya observados, devoluciones pendientes y stock ambulante. Comprobar índices de clientes_auth por cliente, remitos por cliente y tipo, y pedidos por remito. El banco local usa funciones ficticias y no acredita las existencias del negocio.
3. Si se hace una prueba manual, mantener el servidor aislado, las salidas a terceros bloqueadas y la configuración indicada en [la guía del carrito](../README.md). Usar `DATABASE_NAME=cpf_carrito_ensayo`, `GUEST_TEST_SOCKET` absoluto y un `DATABASE_USER` de ensayo distinto de root. No definir DATABASE_HOST. Mantener GUEST_CART_CHECKOUT en 0 hasta validar catálogo y revisión. Activarlo únicamente en la instancia descartable. En esta rama el acceso a una base con TCP habilitado se rechaza.
4. Probar el mínimo de USD 200 en mercadería con IVA y flete aparte, recompra verificada sin mínimo de importe, lotes de diez, vendedor faltante, promociones, cambio de precio o stock, sesión vencida, reintento, Mis pedidos y recepción por el ERP. No registrar un pedido ante cualquier rechazo. Una confirmación aceptada debe generar un único preliminar y su acuse, sin reserva, cobro, facturación, despacho ni notificaciones.

**Recuperación.** Apagar la confirmación, detener el entorno aislado, conservar únicamente evidencias sin datos y descartar la instancia temporal. Volver a la copia anterior. No eliminar acuses ni revertir tablas compartidas. El paso a producción exige revisión independiente, definición de las fuentes y una autorización posterior.
