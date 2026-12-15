# Disponibilidad y demanda insatisfecha · Carrito invitado 1.6.2

**15/12/2026 · Sistemas · Ensayo aislado sobre 1.6.1**

Último cambio — Cálculo de cantidades ofrecibles y registro por intención y código, con seguimiento al convertir el pedido.

## Preparación y prueba

Con los requisitos de [1.6.1](../quick161/LEEME.md), crear una copia nueva y aislada con las vistas y tablas de 1.5.10. El instalador `scripts/guest/stock162/instalar.cjs` carga `demanda.sql` después del esquema anterior. El instalador exige una base de laboratorio y verifica el aislamiento. La tienda nunca crea tablas ni escribe la fuente de compras. Preparar una base nueva para repetir la instalación.

Desde la raíz del proyecto, con `MYSQL_TEST_HOME` apuntando al motor local de ensayo, ejecutar la prueba independiente.

~~~sh
python3 scripts/guest/mysql/aislado.py scripts/guest/stock162/pruebas.cjs
~~~

El ensayo crea datos ficticios en una base desechable. Incluye 20 códigos, 83 unidades por USD 205, cinco faltantes simultáneos, agotados, paquetes de diez, selección compatible, ranking de 14 días completos, consultas concurrentes, bajas voluntarias, aprobación en dos áreas, conversión de 12 y 8 códigos, recuperación, reversión y conciliación por línea. El motor se detiene al terminar.

En la prueba de la tienda se requieren `GUEST_STOCK_V162=1` en el servidor, `NEXT_PUBLIC_GUEST_STOCK_V162=1` al compilar y los permisos anteriores de precio, pedido y mínimo de primera compra. Para volver a 1.6.1 apagar ambas opciones y recompilar. Conservar los acuses y los registros de demanda.

## Reglas del cálculo

La oferta se limita a la cantidad solicitada y al stock físico menos el comprometido, en múltiplos completos de la presentación publicada. Ante información ambigua o una discrepancia con la lista, la línea requiere revisión. Un dato faltante, una cantidad mal escrita o un múltiplo incorrecto no cuentan como quiebre. El comprador recibe las diferencias y, en su caso, hasta cinco propuestas. Cada propuesta permite sumar una presentación. No se exponen cantidades de depósito, ventas ni facturación.

Una alternativa de producto se identifica con el código de origen y exige igual equipo, marca, categoría y tipo según el criterio de [Pedido rápido](../quick160/LEEME.md). Para completar el mínimo se priorizan referencias vigentes del ranking y se puede ofrecer surtido adicional, incluso otra unidad de un modelo ya elegido. La revisión y el ajuste no reservan mercadería. El servidor coteja otra vez los importes y la disponibilidad al confirmar.

## Cómo leer la demanda

La referencia opaca de la intención debe conservarse al ajustar el carrito. La genera el servidor por sesión y carrito web o por titular y serie de WhatsApp. Una nueva intención independiente tiene otra referencia. Se evitan duplicados dentro de la misma intención. No se intenta identificar a una persona entre navegadores o pedidos nuevos.

| Dato | Alcance |
| --- | --- |
| `solicitada` y `ofrecida` | Primer pedido válido con faltante y unidades ofrecibles para ese código. Se puede actualizar la oferta ante un nuevo control. Las demás líneas se incorporan al registrar el preliminar. |
| `aceptada` | Cantidad en el último ajuste aceptado y después en el preliminar. Cero indica retiro explícito. NULL indica que todavía falta una decisión. |
| `faltante_observado` | Diferencia de disponibilidad registrada una vez por intención y código. |
| `faltante_tras_ajuste` | Del faltante observado se descuenta lo recuperado si la aceptación superó la oferta inicial. Una reducción voluntaria adicional no agranda el faltante. NULL indica decisión pendiente. |
| `convertida` | Cantidad vinculada por detalle a un pedido del mismo cliente y vendedor. En el esquema del ensayo se convierten líneas completas. |
| `comprada` | Cantidad neta acreditada por el ERP para el documento y el código correspondientes. Sin respaldo o ante datos inconsistentes queda en NULL. |

Ejemplo de prueba con seis unidades pedidas y tres ofrecibles. Aceptar una en lugar de tres sigue reflejando tres unidades de faltante. Si antes de confirmar vuelve a haber stock y se aceptan las seis, el faltante tras el ajuste es cero. La apertura de un carrito sin decisión posterior queda sin clasificar. Las unidades no disponibles representan demanda observada y no demuestran ventas perdidas.

## Verificación de Sistemas antes de cualquier uso comercial

- `carrito_resultado_162` muestra el detalle de ensayo. `carrito_quiebres_162` toma únicamente faltantes de intenciones clasificadas como comerciales. Todas las operaciones del laboratorio se registran como ensayo. La clasificación de pruebas, internos y operaciones comerciales debe provenir de un origen validado por Sistemas, nunca del visitante. El indicador comercial debe quedar vacío en el ensayo.
- `carrito_compra_162` representa una fuente de lectura que el ERP debe proporcionar y validar. La prueba la simula con una tabla sin datos iniciales. Por documento definitivo y código se usa únicamente la última revisión. Debe indicar cantidad neta conciliada, contemplando devoluciones y reversiones. El ERP puede retirar la confirmación mediante una revisión posterior. La tienda no considera una solicitud, una aprobación, un comprobante ni el pago de otro documento como prueba de compra.
- Acordar los permisos mínimos de lectura y escritura, la clasificación de operaciones y el plazo de conservación. Las tablas auxiliares no contienen nombres, teléfonos, domicilios ni correos. Los enlaces de pedidos y las referencias opacas son de uso interno.
- Antes de publicar indicadores, medir el costo en la réplica, controlar por código el stock disponible para otra cuenta y cotejar los totales contra los documentos del ERP. No sumar recargas ni inferir abandono a partir de registros sin decisión.
