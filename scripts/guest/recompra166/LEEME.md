# Carrito 1.6.6 · Recompras con ARM o vendedor humano

**16/12/2026 · Sistemas · Candidata para laboratorio**

Último cambio — Se conserva la asignación del cliente y se registra cada recompra por separado. Se puede recuperar un pedido tras perder la respuesta sin tocar el acuse de alta.

Parte de la 1.6.5 (528b7eb), con las funciones de catálogo, invitado y cuenta de esa rama. Las adaptaciones particulares de la tienda en servicio requieren un cotejo separado. El único destino de esta entrega es una copia nueva y aislada. Las opciones de cuenta permanecen desactivadas por defecto.

## Circuito

1. La primera compra como invitado conserva su solicitud y el control de Ventas y Administración. Sólo el ERP procesa definitivos. Se mantiene el vínculo por renglón para conversiones parciales.
2. Si la cuenta conserva al ARM, se exige vendedor técnico activo, identificado y único. Desde la 1.6.7 se conserva el indicador de informes del ERP y se coteja aparte la atribución. Deben coincidir cuenta, autorización vigente, pedido, remito normal entregado y pago conciliado según el dictamen. Si existe una solicitud original, se requiere que el ERP haya convertido todas sus líneas. Una entrega parcial por sí sola no autoriza otra compra. Una cuenta con vendedor humano conserva su vendedor y las condiciones vigentes.
3. Se vuelven a controlar sesión, selección, condiciones, precios y stock al confirmar. Un nuevo carrito lleva otra referencia aunque se repitan artículos y cantidades. El preliminar, sus líneas, el comprobante completo y los dos avisos se guardan en una sola transacción. Si falta un registro, se revierte el conjunto.
4. Ante una respuesta perdida, consultar la misma referencia. Otra cantidad o cuenta con la misma referencia queda bloqueada. El cliente recibe un aviso de recepción en la simulación. El aviso interno se destina al vendedor humano o al rol Ventas si sigue el ARM. El conector debe resolver el destinatario y emitir una sola vez. La tienda no reasigna cartera, liquida comisiones ni registra captaciones por recompra.

## Ensayo reproducible

Seguir la [preparación de cuentas y comandos de prueba](../account165/LEEME.md) con Node 24, dependencias del proyecto, Chrome y MySQL 8 aislado, sin conexiones ni datos reales. La [vista de habilitación](../erp/esquema.sql) y la [protección de la primera compra](../arm158/bloqueo.sql) son las de esta rama. En una copia nueva, instalar [acuses.sql](acuses.sql) antes de [avisos.sql](../accountNotices165/avisos.sql). El ensayo integral prepara el conjunto automáticamente.

| Caso | Resultado exigido |
|---|---|
| Dos cuentas, web y WhatsApp | Cuatro preliminares distintos. Cada uno con 20 códigos, 83 unidades, USD 205 y el vendedor de la cuenta. |
| Entrega pendiente, pago sin conciliar o entrega rectificada antes del cierre | Recompra ARM bloqueada. Ningún pedido o aviso nuevo. |
| Cinco cierres de la misma operación y respuesta perdida | Un solo preliminar, un comprobante, un aviso al titular y uno interno. |
| Dos decisiones de comprar la misma selección | Dos referencias independientes. Sigue siendo recuperable la primera. |
| Falla al registrar avisos, cambio de precio o baja de autorización | Sin escrituras parciales. |
| Activación y desactivación del acceso | Una referencia ya usada no se confirma por la otra vía. No se reenvían avisos pendientes. |

## Integración pendiente

Los ensayos locales simulan las restricciones del alta por separado. El acuse de recompra usa un identificador de pedido INT firmado en ambos extremos de la relación con avisos. No presupone que la definición ni el contenido del alta del ERP sean los de este laboratorio. No aplicar estos archivos como migraciones sobre tablas existentes.

Contrastar en privado las definiciones de las tablas, claves, restricciones, vistas y disparadores con el adaptador de pruebas. Validar el circuito de alta real, el contenido de sus acuses y el ingreso, estado, revisión, confirmación y recuperación de cuentas. Cotejar la [bandeja para cuentas ya identificadas](../account165/bandeja.sql), los [destinatarios y emisores de avisos](../accountNotices165/LEEME.md), los informes individuales y las comisiones en la réplica. El [verificador de conciliación](../contrato166/LEEME.md) permite comparar el pedido con observaciones independientes del ERP.

## Retiro

Pausar cierres y entregas, conservar referencias, avisos y comprobantes y conciliar operaciones en curso. Desactivar juntas las dos opciones de acceso y recompilar. En una base preparada con acuses de recompra, la vía anterior de cuentas queda bloqueada. Para volver al ensayo previo, usar su copia y versión juntas, en un entorno separado. No borrar acuses ni repetir pedidos o avisos al volver.
