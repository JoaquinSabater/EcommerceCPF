# Carrito 1.5.7 · ARM – Captación Digital

**15/12/2026 · Responsable funcional Dirección · Validación técnica Sistemas · Sólo ensayo en copia aislada**

Último cambio — La primera compra admite un identificador técnico reservado cuando el ERP exige vendedor. El ARM conserva la captación y el origen. El vendedor de cartera aparece recién al aceptar el pase. La rama incluye la 1.5.6 (`3a1e3b9`) y las anteriores. Usar una sola copia.

**Alcance.** La tienda guarda la identificación de la primera operación y ofrece vistas y controles para la réplica. El sistema de gestión debe aportar las validaciones, la correspondencia del pedido, el pago y las salidas de sus informes. Esta entrega carece de permisos para crear cuentas, liquidar, emitir documentos, cambiar comisiones o publicar en producción. La marca de exclusión por sí sola no acredita que un informe la respete.

## Ensayo automático desde la raíz

Usar una copia limpia y descartable, sin archivos de entorno ni conexiones externas. Preparar Node 24, dependencias de la tienda, Python, MySQL 8.4 local, OpenSSL, Playwright y Chrome según la [guía de laboratorio](../erp/GUIA.md). Ejecutar los comandos de a uno. Los dos últimos recrean las mismas capturas.

~~~sh
node --test scripts/guest/arm157/*.test.cjs scripts/guest/erp/arm.test.cjs scripts/guest/differences/pruebas.cjs scripts/guest/whatsapp/arm/bridge.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/erp/tecnico.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm157/pruebas-pase.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm156/pruebas-oportunidad.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm156
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm157
~~~

El banco usa datos ficticios en MySQL y un navegador real. Reproduce localmente el traspaso desde WhatsApp. Los identificadores sembrados por los guiones pertenecen a sus bases efímeras. Nunca trasladarlos a la réplica. Se espera un único preliminar y un único acuse por 20 códigos, 83 unidades y USD 205 después de los reintentos.

## Prueba manual y controles previos

1. Preparar copias **distintas** para el control y el candidato, con el mismo corte ficticio, sin datos reales, notificaciones, facturación externa, tareas ni accesos a producción. Guardar las salidas de control antes de probar la incorporación del técnico. Para la variante sin vendedor usar la [1.5.6](../arm156/LEEME.md) sólo si su estructura lo admite.
2. En la copia técnica nueva `cpf_carrito_ensayo`, por socket local sin TCP, ejecutar primero `node scripts/guest/erp/verificar-primera.cjs --tecnico` y `node scripts/guest/erp/instalar.cjs --verificar`. Son verificaciones de lectura. Identificar la primera restricción de vendedor en el alta, el pedido, el remito o el guardado por sesión. Verificar que exista `vendedores.nombre`. Conservar el indicador de informes de la réplica. Ante una incompatibilidad frenar e informar el campo, sin forzar cambios.
3. En la copia compatible, preparar [las tablas de la tienda](../erp/GUIA.md) con `node scripts/guest/erp/instalar.cjs --instalar` y [la selección de WhatsApp](../whatsapp/LEEME.md). Cargar una sola vez [oportunidad.sql](../arm156/oportunidad.sql) y luego [atribucion.sql](atribucion.sql) en esa misma base. Este último reemplaza la vista auxiliar de lectura del vendedor del definitivo. Las tablas auxiliares arrancan vacías. Evitar superponer el esquema a otro ensayo.
4. El responsable de la réplica prepara un único registro **ARM – Captación Digital** dedicado, sin historial ni usuario de acceso. La 1.6.7 admite el valor de informes propio del ERP. Excluirlo de listas de selección humana, permisos, cupos, objetivos, reparto, cartera, comisiones y rankings. Verificarlo en cada módulo. Reservarlo antes del alta con `node scripts/guest/arm157/registro.cjs --registrar "$GUEST_ARM_SELLER_ID_V157"` usando exclusivamente el ID revisado en esa copia. El comando sólo escribe la reserva. Rechaza IDs reutilizados, otro nombre, duplicados e intentos de reactivación.
5. Conservar los controles de laboratorio de tienda y WhatsApp. Sólo en el servidor de ensayo y los importadores, usar `GUEST_ARM_V156=1`, `GUEST_ARM_WITHOUT_SELLER_V156=0`, `GUEST_ARM_TECHNICAL_V157=1` y `GUEST_ARM_SELLER_ID_V157` con el ID reservado. La variante sin vendedor requiere `GUEST_ARM_WITHOUT_SELLER_V156=1`, modo técnico apagado e ID ausente. Las variantes son excluyentes. Durante el ensayo técnico las dos rutas antiguas de alta y preliminar de prospecto responden 409 para evitar duplicados.
6. Reproducir [el flujo de oportunidad](../arm156/oportunidad.md) con `registrarAlta` y `registrarPrimera` a partir de las validaciones independientes. Para el modo técnico el dictamen de primera compra lleva `vendedor_id` coincidente con la reserva y el cliente. El navegador y el chat no eligen al vendedor. El usuario de tienda sólo debe poder agregar el cierre a `arm_cierres`, sin modificarlo ni administrar reservas, clasificaciones, pagos o pases.
7. Para la prueba histórica, identificar los documentos validados en `arm_referencias_erp`. En [1.5.9](../arm159/LEEME.md) el ERP vincula por renglón y `arm_pedidos_definitivos` es una vista de consulta. Conservar el vendedor de la operación, incluso si la valida un operador. Importar las revisiones de pago en `arm_primeras_compras`. La conversión requiere la primera compra válida al contado, íntegramente conciliada. Registrar receptores humanos en `arm_receptores` y el pase en `arm_pases` con cupo, aceptación, titular coincidente, historial y próxima acción. Distinguir despacho y recepción conforme.
8. En la fuente de ensayo autorizada registrar en `arm_clasificaciones` la intervención verificada. Para esta prueba se agrupan como digitales la autónoma y el apoyo exclusivamente operativo. La asistencia comercial, los conflictos, la falta de evidencia y las reversiones quedan en revisión. Cargar en `arm_aplicaciones` cada movimiento atribuible al primer pedido por su referencia única y el documento de origen. Separar importes en centavos, despachos, cobros, devoluciones, flete y percepciones. Retener los importes sin vínculo suficiente. Las vistas `arm_atribucion_primera` y `arm_movimientos_primera` permiten el cotejo. El ERP debe conservar y contrastar por separado las operaciones humanas. Evitar sumar cabeceras al detalle.

## Aceptación en la réplica

- Comparar la misma historia antes y después del pase. Probar también una venta existente, una validación administrativa, una gestión comercial, intentos simultáneos, un ID no autorizado y una cuenta con preliminar anterior. Verificar que el técnico nunca reciba cartera ni pueda iniciar sesión. En Mis pedidos debe figurar «Atención digital».
- Primera compra digital por 205. Despachar 120, transferir la cuenta una vez conciliada y despachar los 85 restantes. La recompra humana de 250 corresponde al vendedor que la realizó. Una devolución digital posterior de 10 deja el neto despachado digital en 195. Revisar el efecto sobre la conversión con el responsable. La devolución no se traslada al receptor.
- Recalcular el mismo período y contrastar cada beneficiario y concepto, incluso sin cambios en el total. Revisar pedidos, remitos, recibos e imputaciones, fletes, percepciones, devoluciones, asignación y actividad del CRM, objetivos, cupos, denominadores y rankings. Verificar que una nueva reasignación no mueva el histórico. Un cobro sin vínculo suficiente queda pendiente de revisión.
- Ejecutar el [comparador de control y candidato](contraste.md) con dos exportaciones independientes del mismo escenario final E1. Incluir las filas indebidas si aparecen. Separar las operaciones digitales, humanas y pendientes para conciliar con el total de empresa sin duplicaciones. Los casos sin exportador se cotejan por documento en la réplica. Documentar versión, resultado por caso, diferencia por informe y primer bloqueo. Los ensayos sintéticos no acreditan el resultado del ERP.

**Retiro.** Suspender enlaces y confirmaciones, detener la tienda de ensayo y conciliar acuses. Conservar el ID reservado con `activo=0` hasta descartar la copia. Evitar quitar la configuración mientras existan cuentas técnicas en esa base. Para volver a la 1.5.6 usar una copia nueva en `3a1e3b9`. Cualquier diferencia sin explicar bloquea el avance fuera de pruebas.
