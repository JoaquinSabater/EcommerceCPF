# Carrito de invitados 1.6.1 · Dólares y pesos de referencia

**15/12/2026 · Responsable técnico Sistemas · Rama de pruebas · Base 1.6.0 (4b0a434)**

Último cambio — Precios en USD con equivalentes en ARS para Accesorios. Incluye [Pedido rápido y el circuito anterior](../quick160/LEEME.md). Usar esta rama sola en la réplica, sin dependencias ni migraciones nuevas.

## Qué ve el comprador

Las fichas, el pedido rápido, el carrito, la selección del enlace verificado de WhatsApp y la revisión muestran ambas monedas. La referencia incluye el valor del dólar, la fecha registrada y la hora de consulta en Argentina. Se puede actualizar sin perder cantidades. Los importes del pedido, el mínimo, la validación y los pases al ERP siguen en USD. El equivalente en pesos se confirma al pagar.

## Prueba local

Preparar la copia aislada con los requisitos de [1.6.0](../quick160/LEEME.md) y ejecutar desde la raíz del proyecto

~~~sh
node --test scripts/cart-guest-exchange.test.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos
~~~

El ensayo crea cotizaciones ficticias en una base temporal. Repetir sin `--pesos` para validar la vista previa en dólares. Ejecutar también `node scripts/guest/erp/ensayar.cjs` en el mismo entorno aislado.

## Validación en la réplica

1. Conservar los ajustes del invitado y de 1.6.0. Solo para el ensayo con precios habilitados, usar `GUEST_SHOW_PRICES=1`, `GUEST_ARS_V161=1` en servidor y `NEXT_PUBLIC_GUEST_ARS_V161=1` al compilar. Con precios ocultos la consulta de cambio debe quedar bloqueada.
2. Confirmar que la última fila de `cotizaciones` para `tipo='general'` corresponde a Accesorios. Cotejar `valor`, `fecha_creacion` y el reloj de la base con el ERP y el ARM. Se conserva la fecha registrada en origen. La hora de consulta se toma en UTC y se presenta en Argentina. Verificar en particular el caso de cambio fraccionario, ya que la tienda clásica aplica otro redondeo. La versión solo lee la cotización en la base de ensayo.
3. Comparar en celular y escritorio el precio unitario, el paquete de diez donde corresponda, los subtotales y el total. Cada importe se convierte desde sus centavos USD y se redondea al centavo ARS más cercano, con las mitades hacia arriba. Por eso el total puede diferir unos centavos de la suma de importes ya redondeados.
4. Usar los 20 códigos sintéticos de las pruebas. El total de 83 unidades y USD 205 debe mostrar ARS 307.500 con el cambio de ensayo a 1.500, ARS 307.602,50 a 1.500,50 y ARS 328.000 a 1.600. Actualizar y verificar que no cambien la selección ni los dólares.
5. Comprobar que una lectura fallida, ambigua, inválida o vencida deje solo los dólares y un aviso. La lectura dura cinco minutos. La fecha de registro puede ser anterior a la consulta y se controla con el mismo límite inicial del ARM, 01/12/2026. Usar el botón de actualización para recuperar los pesos sin recargar la página.
6. Repetir desde la web y desde un enlace de prueba verificado. Cotejar doble aprobación, conversión parcial de 12 y 8 códigos, existencias y acuse único según la guía anterior. La tienda clásica y los mensajes salientes de WhatsApp quedan fuera de este cambio.

## Recuperación

Desactivar ambas opciones de la 1.6.1 y recompilar o volver a `4b0a434` en una copia separada. Conservar los carritos, pedidos y acuses para su conciliación. Esta entrega queda limitada a pruebas.
