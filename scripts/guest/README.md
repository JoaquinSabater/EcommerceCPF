# Carrito invitado · Prueba y puesta en marcha

**1.4.0-rc.3 · 14/12/2026 · Responsable funcional Ignacio Virdis · Tienda Joaquín · ERP Gabriel**

Último cambio — Integración desde la revisión 7e28058 de la tienda. Control de cantidades escritas, recuperación con catálogo parcial y selección del archivo de precios desde el servidor.

## Alcance

Esta entrega incluye la base del piloto de enlaces y la funcionalidad de invitado. Abrir una selección desde WhatsApp con un enlace de propuesta firmado es un piloto separado. Mantenerlo apagado para probar la compra como invitado. No aplicar también los parches 1.3, rc.1 ni rc.2.

El visitante abre `/public` o `/public/carrito`, elige en `/invitado` y puede volver a ver su selección en la misma pestaña y dominio durante hasta 24 horas. El ingreso indica cómo solicitar el alta por WhatsApp. Solo la revisión autenticada y la confirmación expresa con cuenta habilitada permiten registrar un pedido preliminar. No hay alta automática, reserva al elegir ni cobro. Si una condición comercial es ambigua, el envío se detiene.

## Ensayo reproducible

En copia limpia sin archivos .env ni conexión a producción. Usar Node 24 y el árbol de dependencias fijado en pnpm-lock.yaml. Los archivos .cjs son pruebas y utilidades. La lógica de la tienda está en TypeScript y TSX. Ejecutar desde la raíz.

~~~sh
pnpm install --frozen-lockfile
node --test scripts/cart-*.test.cjs
node scripts/guest/acceso.cjs
node scripts/guest/catalogo.cjs
node scripts/guest/rutas.cjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
node scripts/guest/integral/ejecutar.cjs --compilar
~~~

Para las pruebas siguientes usar Python 3.9 o superior, OpenSSL y MySQL 8.4 de laboratorio. Definir `MYSQL_TEST_HOME` con la carpeta de la distribución que contiene bin/mysqld, sin apuntar a un directorio de datos. Usar un entorno de ensayo con soporte de sockets Unix. Para el último comando se requiere Playwright disponible para Node y Chrome en la Mac o `CHROME_TEST_PATH` con su ejecutable. No hace falta cambiar las dependencias de la tienda.

~~~sh
python3 scripts/guest/mysql/aislado.py scripts/guest/transaccion.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/protectores-20.cjs
node scripts/guest/integral/ejecutar.cjs
~~~

Cada ensayo inicializa su propio MySQL sin TCP, genera cuentas ficticias y descarta los datos tras finalizar. El ensayo integral usa un certificado local temporal y sustituye el adaptador de MySQL en una copia de la aplicación. Esperar rechazos controlados por cuenta y cambio de precio en el registro. El caso final debe producir un único pedido preliminar de 300 unidades y USD 245. La otra prueba modifica 20 SKU de 81 a 83 unidades y exige una nueva conformidad antes de registrar el pedido.

## Integración en la tienda de pruebas

1. **Joaquín** verifica qué revisión sirven los dos dominios y preserva la compilación anterior. Si difiere de la base de esta rama, integrar las diferencias y repetir los ensayos. Revisar también la navegación, los accesos de prospectos, las cuentas con sesión previa y el carrito habitual. Algunas rutas y la gestión de sesiones cambian aun con el piloto apagado.
2. **Gabriel** valida las funciones de stock neto y el esquema transaccional del pedido y su detalle. Preparar la tabla de acuses con `scripts/guest-orders.sql` en el mismo MySQL InnoDB. Los archivos `guest-list.example.sql` y `guest-eligibility.example.sql` describen los datos requeridos. No ejecutarlos directamente contra el ERP. Exponer a la tienda la publicación activa de la lista y una única fila de habilitación por cliente, con alta, recompra y condiciones verificadas. Confirmar la asignación de vendedor del cliente cuando sea obligatoria. No inventar datos faltantes.
3. **Joaquín y Gabriel** prueban primero el catálogo y la revisión, después la confirmación en una base de ensayo sin facturación, despacho ni avisos. Comprobar al menos un enlace desde WhatsApp en teléfono físico, un cliente recurrente, una primera compra, una cuenta sin habilitación, una sesión vencida y un cambio de precio o stock. Corroborar fotos, múltiplos, envío aparte, artículos sin modelo, promociones y el resultado en Mis pedidos y ERP. Un solo pedido para el cliente correcto aun si se pierde la respuesta. Cero para las operaciones rechazadas.

| Configuración de ensayo | Valor y control |
|---|---|
| NEXT_PUBLIC_GUEST_CART | 1 al compilar la copia privada. Apagado por defecto. |
| GUEST_CART_ENABLED, GUEST_SHOW_PRICES | 1 en el servidor de pruebas. |
| GUEST_CART_CHECKOUT | 0 al inicio. 1 solo al ensayar la confirmación en la base aislada. |
| GUEST_CART_ORIGIN | Origen HTTPS exacto, sin barra final. Mantener un mismo dominio durante todo el recorrido. |
| GUEST_LIST_FILE_ID | ID exacto del archivo de lista aprobado que usa el ARM. Configurarlo solo en servidor y cotejarlo con la publicación. Si falta o no coincide, el catálogo no se abre. |
| GUEST_FIRST_MIN_CENTS, GUEST_REPEAT_MIN_CENTS | 20000 y 0 en centavos de USD. IVA incluido y envío aparte. |
| NEXT_PUBLIC_CART_PILOT, CART_PILOT_ENABLED | 0 durante estas pruebas. |

Mantener la configuración de firma de sesión de la tienda en el servidor. La lista debe tener una sola fila activa, el texto JSON original, su SHA-256, el número de artículos, versión y hora de verificación en milisegundos con antigüedad menor a dos horas. No alterar esa hora para forzar la carga.

## Recuperación

Ante una inconsistencia apagar primero GUEST_CART_CHECKOUT, después GUEST_CART_ENABLED, retirar NEXT_PUBLIC_GUEST_CART al recompilar y restaurar la revisión y configuración anteriores. Comprobar el ingreso habitual y los pedidos existentes. Preservar los acuses y pedidos ya registrados. Si solo se ensayó en una copia, cerrar la copia alcanza. No ejecutar migraciones ni fusionar a la rama principal automáticamente.
