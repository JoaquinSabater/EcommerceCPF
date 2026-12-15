# Carrito 1.5.9 · Conversión parcial por renglón

> Documento histórico. En esta rama rige la [guía 1.5.10](../arm1510/LEEME.md). Usar sus comandos y sus criterios de aprobación y conversión.

**15/12/2026 · Responsable de la prueba Sistemas · Validación funcional Ventas y Administración · Base 1.5.8, revisión 3974711**

Último cambio — La tienda consulta el destino de cada renglón en `pedido_preliminar_detalle.pedido_id`. Un preliminar puede terminar en varios pedidos. El ERP decide qué procesa y cuándo. Esta entrega es para pruebas aisladas y contiene las mejoras anteriores.

## Qué queda en cada sistema

| Operación | Responsable |
|---|---|
| Ficha de invitado y solicitud | La tienda crea la ficha inhabilitada, un preliminar y su detalle. Registra el acuse y la captación. No genera usuario para el vendedor técnico. |
| Aprobaciones | Dos personas distintas de Ventas y Administración validan la misma revisión de la ficha. La doble aprobación permite habilitar al cliente. Por sí sola no procesa ningún renglón. |
| Pedido definitivo | El operador del ERP procesa la selección y el ERP completa el vínculo de los renglones. La tienda consulta el estado y conserva el número del preliminar. |
| Reservas, remitos, comprobantes y despacho | Permanecen en el ERP. La tienda y su instalación no crean columnas, índices ni disparadores sobre `pedidos` o `remitos`, ni escriben en esas tablas. |
| Seguimiento | Se cuentan renglones, no unidades físicas. Una asociación a un documento inexistente o con otro cliente o vendedor queda en revisión. Los identificadores de los definitivos permanecen internos. |

## Antes de integrar en la réplica

1. Usar **una copia de ensayo nueva** con datos ficticios, sin salidas, tareas ni conexión a producción. Trabajar sólo con esta rama. No superponer instalaciones. No retirar controles del ERP para pasar las verificaciones. Si existen disparadores ajenos en la copia, detener la instalación y revisar la compatibilidad en forma privada.
2. Comprobar en lectura que `pedido_preliminar_detalle.pedido_preliminar_id` identifica el origen y que `pedido_id` inicia en NULL o 0 y admite varios renglones por destino. Verificar que el ERP conserva el detalle al procesarlo. Este ensayo cubre renglones completos. Fraccionar la cantidad de un único SKU requiere confirmar cómo lo registra el ERP.
3. Seguir la [preparación y los comandos de prueba](../arm158/LEEME.md) de **esta rama**. Las rutas de la 1.5.8 se mantienen para el formulario, los controles y el carrusel. Los scripts de prueba se ejecutan exclusivamente sobre datos ficticios. El simulador [simular-erp.cjs](../arm158/simular-erp.cjs) representa al operador en bases efímeras sin red. No instalarlo ni ejecutarlo en la réplica.
4. Usar el ID de vendedor técnico reservado en esa copia. Los IDs de ejemplo nunca se trasladan a la configuración. El registro debe estar excluido de los informes individuales y conservar su origen digital. La cuenta de tienda no debe poder habilitar clientes ni decidir aprobaciones, completar el vínculo, emitir, liquidar o cambiar permisos.
5. El adaptador ensayado protege solicitudes, decisiones, altas y preliminares mediante controles de laboratorio. Validar la pantalla de autorizaciones, los usuarios y la transacción en el entorno privado. Los controles de la ficha y del detalle **no interceptan operaciones independientes del ERP**. En todas las vías de guardado el ERP debe validar la habilitación y las aprobaciones antes de emitir. Guardado del definitivo y vínculo de las líneas deben confirmarse juntos y revertirse juntos ante un error.
6. Revisar cuándo el ERP compromete el stock. Con stock justo, confirmar que al vincular un renglón no se descuente dos veces la misma reserva. Si una aprobación vence entre tandas, el saldo queda detenido para revisión humana. No alterar los renglones ya vinculados ni forzar la conversión.

## Prueba de aceptación por web y por enlace de WhatsApp

Usar dos comercios ficticios independientes. En cada canal empezar con 20 códigos de protectores, 83 unidades y USD 205. Con cero o un visto bueno confirmar que no se pueda habilitar al cliente ni procesar el pedido. Invertir el orden de los roles entre canales. Con ambos aprobados verificar que no aparezca ningún definitivo automáticamente.

| Acción del ERP | Estado desde el mismo enlace o la misma sesión | Control |
|---|---|---|
| Habilitar al cliente | Ficha aprobada, procesamiento pendiente | 0 definitivos |
| Procesar 12 códigos | 12 de 20 procesados, quedan 8 | 1 definitivo, 49 unidades y USD 120 |
| Reintentar la primera tanda | Sin cambios | Sin duplicados ni nueva intención |
| Simular falta de stock en la última línea de la segunda tanda | Siguen procesados 12 | Deshacer toda la segunda tanda |
| Reponer ese SKU y procesar los otros 8 aun con un SKU anterior agotado | Pedido procesado completo | 2 definitivos. La segunda tanda suma 34 unidades y USD 85 |

Debe quedar una ficha, una captación, un preliminar y un acuse por recorrido. Recargar y verificar que el número se mantiene. Probar también conversión total en un único documento, rechazo de un vínculo ajeno, baja de existencias, cambios de precio, reintentos simultáneos y un pedido habitual ajeno al ARM. Verificar que las cantidades del carrusel se preservan.

## Control comercial y retiro

`arm_pedidos_definitivos` es una vista de consulta. El alta invitada se sigue por renglón. `arm_referencias_erp` conserva la evidencia separada para conciliación y el circuito anterior. Procesamiento completo, pago conciliado y pase de cartera son estados distintos. El dictamen de pago disponible acredita un solo documento. Si hay varios, el conjunto permanece en revisión comercial. No sumar captaciones ni dar por pagado el total a partir de uno de los documentos.

Contrastar [comisiones y estadísticas](../arm157/contraste.md) con los resultados de control. Informar versiones, secuencia de guardado, recuentos y primer bloqueo sin datos personales. Si una validación falla, suspender enlaces y confirmaciones, conciliar acuses, conservar evidencia y descartar la copia. Para comparar con 1.5.8 usar otra base efímera en 3974711. No instalar esa versión sobre la réplica del ERP.
