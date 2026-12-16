# Carrito 1.6.12 · Pedido rápido por diseño

**16/12/2026 · Sistemas · Rama de pruebas**

Último cambio — Familia completa, orden natural por marca y modelo, numeración y accesos por marca. Base acumulada [1.6.11](../replica1611/LEEME.md) en `05c983b`. Usar una sola copia. No se agregan dependencias, tablas, permisos ni reglas comerciales.

## Instalación en réplica

Compilar y servir juntos la interfaz y la ruta `/api/invitado/productos`. El cliente de Pedido rápido pide `rapido: true`, que la API anterior rechaza. Mantener los requisitos del [laboratorio](../erp/GUIA.md) y de la [tienda](../pedido167/LEEME.md). Comprobar el carrito de invitados y la búsqueda paginada, además de `NEXT_PUBLIC_GUEST_QUICK_V160=1` al compilar y `GUEST_QUICK_V160=1` en el servidor.

Con o sin la exploración avanzada se entrega el índice de diseños. Mantener el mismo valor en `NEXT_PUBLIC_GUEST_BROWSE_V164` y `GUEST_BROWSE_V164`. La versión respeta la configuración de destacados. Ver productos conserva sus páginas y su orden comercial. En Pedido rápido el orden de la lista es independiente de las sugerencias de ventas.

## Comprobación en una copia desechable

Usar Node 24, TypeScript, Playwright, Chrome, Python, OpenSSL y MySQL 8.4 local. Definir `MYSQL_TEST_HOME` con la distribución del motor. Emplear una copia limpia sin archivos de entorno, sin credenciales y sin servicios externos. El ensayo crea su propia base temporal y por defecto utiliza artículos sintéticos.

~~~sh
node --test scripts/cart-guest-family1612.test.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --lista1612
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky --lista1612
~~~

## Criterios de aceptación

1. En celular y escritorio buscar «Silky 2.0» en Pedido rápido. En la muestra, el único diseño abre sus 99 SKU sin pulsar «Ver más». Con datos distintos se espera el total disponible de la lista y del stock de ese momento. Confirmar que no hay códigos repetidos y que, por ejemplo, G2 precede a G10.
2. Probar «funda silicona». Con más de 24 coincidencias y varios diseños se presenta el índice alfabético. Abrir Silky para obtener el mismo conjunto. En listas pequeñas se abren todos los grupos. Otra familia de la muestra contiene 121 variantes para comprobar la unión automática de tandas de hasta 120.
3. Probar los botones de marca y «Todas». Cada vista numera desde 1, muestra la cantidad de referencias y mantiene lo agregado en otras marcas. Contrastar la búsqueda por diseño y marca escritos, el selector superior, la tira de diseños y el regreso desde Ver productos. El SKU compartido A20/A30 conserva una única cantidad al buscar por cualquiera de los dos modelos.
4. Cargar cantidades en las posiciones inicial, media y final. Repetir con dos unidades de cada SKU. Cotejar códigos, unidades e importes con la misma lista. No enviar el pedido. Las cantidades disponibles y los precios se revalidan en el circuito habitual.
5. Al cambiar la edición o el stock entre tandas, descartar la lectura incompleta y volver a pedirla una vez. Si falla otra vez, mostrar el error y habilitar el reintento manual. Verificar que no se muestra un lote parcial como si estuviese completo. Probar cambios rápidos de búsqueda y registrar los tiempos en la réplica.

## Recuperación

Si hay diferencias, detener la prueba y registrar la consulta, el diseño, los conteos y el primer error sin datos de clientes. Conciliar operaciones abiertas según la guía anterior. Recuperar juntos el servidor y la interfaz de la 1.6.11 con sus opciones previas. Conservar pedidos, comprobantes y datos. No hay migraciones que deshacer.
