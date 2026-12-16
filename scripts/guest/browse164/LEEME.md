# Carrito de invitados 1.6.4 · Diseños, modelos y orden comercial

**15/12/2026 · Sistemas · Solo para validación en réplica**

Último cambio — Pedido rápido presenta el total de variantes y todos los diseños de la búsqueda. El comprador puede filtrar por marca y modelo, buscar uno de los equipos de una funda compartida y abrir los modelos de un diseño.

## Entrega acumulada

Usar esta rama una sola vez en una copia aislada nueva. Incluye [1.6.1](../quick161/LEEME.md), [1.6.2](../stock162/LEEME.md) y [1.6.3](../notices163/LEEME.md) a partir de las revisiones cd2a92a y 5b1f0ea. La integración previa a este cambio es b0f659c. Cotejar los cambios propios del subdominio antes de integrar. No volver a aplicar las ramas anteriores encima. No se publica en producción.

Mantener los requisitos de búsqueda avanzada, fichas aprobadas, diseños y Pedido rápido de [1.6.0](../quick160/LEEME.md). Para el ensayo completo preparar los esquemas de las dos entregas previas, sus controles de acceso y sus opciones de laboratorio. La 1.6.4 no incorpora nuevas dependencias ni tablas operativas. Activar `GUEST_BROWSE_V164=1` en servidor y `NEXT_PUBLIC_GUEST_BROWSE_V164=1` al compilar. Desplegar ambas partes juntas en la réplica. La tienda clásica conserva su buscador anterior.

## Qué validar

1. Con «funda silky» y Todos, cotejar los diseños y los códigos contra el listado vigente y la disponibilidad del ERP en el mismo corte. Pedido rápido muestra todos los diseños de las coincidencias disponibles. Hasta 24 variantes se ven directamente. Por encima de 24, cada diseño se abre con hasta 120 referencias por tanda. Ver productos conserva las fichas de 24 en 24. Ambas vistas comparten cantidades y filtros.
2. Elegir marca y modelo. El filtro de modelo toma las opciones de la marca elegida. El cambio de marca limpia el modelo. Buscar A20 y A30 por separado y en conjunto, incluyendo espacios alrededor de la barra. Las referencias A20/A30 mantienen su código, precio y presentación únicos. Comprobar que A20s, Ultra, Plus y tecnologías distintas sigan separados. Sólo se descomponen denominaciones con modelos completos y reconocibles. Un texto ambiguo como A20/30 requiere aclarar la ficha en origen.
3. Cotejar la [vista agregada del ARM](../quick160/DATOS.md) por los 14 días completos anteriores al día de consulta en Buenos Aires. Sobre los códigos disponibles, se toman tres por unidades y dos adicionales por importe neto y se repite el ciclo. Cada diseño ocupa la posición de su primera coincidencia en el orden global. Al desplegarlo se aplica el ciclo a sus variantes. Desde 1.6.5 se desempata por la otra métrica y código. Se exigen verificación y continuidad. Sólo la cobertura parcial lleva aviso. La [concentración](../concentration165/LEEME.md) es interna del ERP. El comprador no recibe cifras de ventas.
4. Si la fuente no es verificable, comprobar que se conserve el orden de búsqueda sin anunciar un ranking. Las referencias sin venta válida siguen disponibles. Confirmar que el producto agotado quede afuera aunque tenga ventas altas. Cambiar el stock o el orden entre páginas debe pedir una nueva lectura y conservar el carrito.
5. Medir en réplica tiempo de respuesta y carga del ERP al abrir el catálogo, escribir y filtrar desde un teléfono. El conteo requiere comprobar todas las coincidencias disponibles, en lotes de hasta 400 códigos. El tiempo de laboratorio no representa el costo del ERP. Confirmar existencia de precios en USD y su referencia en pesos. Probar también doble aprobación, faltantes, avisos simulados y conversión parcial.
6. Informar revisión probada, enlace de ensayo, corte, cantidades por diseño, resultados de ambos modelos, orden y tiempos. Si hay diferencias, identificar el código y paso sin datos de clientes ni credenciales.

## Reproducir en laboratorio

Usar el entorno de 1.6.0 con MySQL temporal, Node, Chrome y Playwright, sin archivos de entorno ni conexiones reales. Desde la raíz de la copia preparada ejecutar

~~~sh
node --test scripts/cart-guest-shared164.test.cjs scripts/cart-guest-ranking164.test.cjs scripts/cart-guest-browser164.test.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky
~~~

El último comando genera diez diseños de ensayo con 282 variantes disponibles y una agotada. Silky 2.0 tiene 100 variantes, la transparente 105 y el resto 77. Las búsquedas A20, A30 y A20/A30 devuelven las mismas dos referencias. Las ventas, precios, fotos y códigos del banco son ficticios. La réplica puede tener otras cantidades. Se incluyen el recorrido de los 20 protectores, la selección por WhatsApp simulada y la comprobación de que explorar Silky no emite pedidos.

## Volver atrás

Desactivar las dos opciones de 1.6.4 y recompilar o usar b0f659c en una copia separada. Conservar cuentas, selecciones, pedidos, acuses, registros de demanda y cola de avisos. Mantener las restricciones de la réplica. No activar mensajería real, operaciones productivas ni permisos nuevos.
