# Carrito 1.6.13 · Pedido rápido por subcategoría

**17/12/2026 · Sistemas · Entrega para validar en réplica**

Último cambio — En «Todos» y en cada filtro, los resultados se agrupan por subcategoría del catálogo. El desplegable de Diseño antepone la subcategoría al nombre y conserva el número cuando existe. Cada encabezado muestra cuántos diseños coinciden con la consulta. Un diseño de 100 variantes cuenta como un diseño.

## Integración

La rama acumula la [1.6.12](../lista1612/LEEME.md) desde `97b5bf3`. Comparar la instalación de destino con esa base para preservar los ajustes locales. Compilar la interfaz con las mismas opciones de Pedido rápido y exploración que el servidor. Mantener la API de productos compatible de la 1.6.12. No se agregan dependencias, migraciones, permisos ni opciones de configuración.

El orden es subcategoría, nombre comercial del diseño, marca y modelo, con orden numérico natural. Los valores de los filtros y las claves de los diseños siguen siendo los originales del catálogo. El orden comercial de «Ver productos», los destacados, las condiciones, los precios y la disponibilidad conservan su origen y sus reglas.

## Ensayo reproducible

Usar una copia limpia sin archivos de entorno y el [laboratorio local](../lista1612/LEEME.md) con Node 24, TypeScript, Chrome, Playwright, Python, OpenSSL y MySQL 8.4. Definir `MYSQL_TEST_HOME` con la distribución local. El banco carga datos ficticios y solo opera en la base desechable.

~~~sh
node --test scripts/cart-guest-subcategories1613.test.cjs
node scripts/guest/erp/ensayar.cjs
base="--busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos"
node scripts/guest/integral/ejecutar.cjs $base --subcategorias1613
node scripts/guest/integral/ejecutar.cjs $base --silky --subcategorias1613
node scripts/guest/integral/ejecutar.cjs $base --silky --lista1612
node scripts/guest/integral/ejecutar.cjs $base --silky --cuenta
~~~

Ejecutar el bloque en un intérprete POSIX como `sh`. Los números del banco son expectativas del ensayo, no límites del catálogo.

## Aceptación en celular y escritorio

1. Abrir Pedido rápido en «Todos». Revisar el orden de los botones y los grupos. Los diseños de una misma subcategoría deben quedar juntos. Comparar la suma de los conteos con el total de diseños y la cantidad de variantes con la consulta al ERP del mismo momento.
2. Abrir Diseño. Comprobar que los nombres empiezan con su subcategoría y siguen el mismo orden que los resultados. Elegir dos diseños homónimos en subcategorías diferentes y cargar cantidades distintas. Alternar entre ambos y volver a «Todos». Los códigos y cantidades se conservan por separado.
3. Buscar «funda silicona», filtrar marca y modelo, elegir una subcategoría y limpiar los filtros. Confirmar que cada encabezado cuenta los diseños visibles tras el filtro. Abrir y cerrar uno sin duplicar encabezados. Con un diseño elegido, el desplegable sigue ofreciendo las otras opciones compatibles para poder cambiarlo.
4. Probar «Silky 2.0», Samsung y A20/A30. Cotejar los SKU de la misma lista y corte de disponibilidad. Al agotar un SKU de prueba se reduce el número de variantes, y el diseño sigue contando mientras haya otra variante disponible. Verificar que un pedido con diferencias requiere revisión.
5. Cambiar a «Ver productos» y volver. Confirmar selección, importes en ambas monedas, fotos y destacados. Ante una interrupción, reintentar sin duplicar pedidos. Registrar diferencias por código y tiempo de carga sin datos de clientes.

## Recuperación

Si la validación falla, detener la prueba y conciliar las operaciones abiertas. Restaurar la compilación y configuración anteriores de la 1.6.12 en la réplica, conservando comprobantes y selecciones. Esta entrega no modifica la base de datos de la tienda.
