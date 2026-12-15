# Captación digital · Ensayo 1.5.6

El ARM acompaña desde el primer contacto hasta la primera compra y el pase. El captador histórico es `ARM_CAPTACION_DIGITAL`, el canal es `whatsapp` y el origen es la fuente inicial comprobable. El captador nunca ocupa el campo de vendedor.

Este modelo sólo se ejecuta en el laboratorio con `GUEST_ARM_V156=1`. El archivo `oportunidad.sql` crea cinco tablas auxiliares y dos vistas en la base efímera. No instala permisos, servicios de sincronización ni cambios de esquema en el ERP.

## Contrato del adaptador

El adaptador interno valida al emisor y opera sobre la misma conexión y transacción que el borrador. Cuando existe el borrador, lo bloquea primero. Serie, titular, comercio y referencias son identificadores opacos de 32 dígitos hexadecimales en minúscula. No se admiten teléfonos, nombres, mensajes ni datos de pago.

1. `captureOpportunity(cx, series, subject, { prospectId, commerce, origin, originRef })` admite registrar una serie antes de emitir la selección. El integrador identifica un único comercio y conserva evidencia del origen (`web`, `campana`, `referido`, `organico` u `otro`). El conector comprueba el formato y la coincidencia, no la fuente externa. Un reintento idéntico recupera la oportunidad. Cambiar los datos originales o cruzar series devuelve `CHECK`. Un titular puede representar varios comercios con sus propios prospectos y series.
2. `requestOpportunity(cx, series, subject)` solicita el alta. Un responsable externo prepara la cuenta y registra en `arm_altas_verificadas` el mismo prospecto, comercio, titular y cliente, más una referencia, su vencimiento en milisegundos UTC y tres validaciones independientes de Administración, Ventas e identidad del titular.
3. `bindOpportunity(cx, series, subject, accountId)` vincula sólo una cuenta nueva, habilitada, con el mismo prospecto, sin vendedor ni pedidos. `requireOpportunity` repite las verificaciones en cada revisión y antes de confirmar. Si falta autorización devuelve `ACCOUNT`. Si hay un preliminar previo por prospecto o cliente devuelve `LEGACY`. El responsable debe conciliarlo antes de reintentar. El conector no borra ni fusiona documentos.
4. `orderOpportunity(cx, series, subject, accountId, orderId)` registra un único preliminar de esa cuenta, sin vendedor ni prospecto legado, en la misma transacción que el pedido y su acuse. Una segunda referencia devuelve `USED`. El dictamen del ERP para operar sin vendedor se valida por separado.
5. `opportunityStatus(cx, series, subject)` devuelve el estado y la próxima acción de `arm_bandeja`. Es una consulta interna. No envía mensajes ni concede permisos para operar.

## Conversión y seguimiento

El adaptador [alta.cjs](alta.cjs) importa un dictamen ya autorizado mediante `registrarAlta(cx, ficha, dictamen)` con una conexión exclusiva de laboratorio sin transacción abierta. El origen de prealta sólo aporta `prospecto_id`, `revision` y `estado` de la última presentación. El dictamen independiente debe indicar el mismo prospecto y revisión, comercio, titular, cliente_id, referencia opaca, vencimiento en milisegundos Unix (`vence`) y los tres controles en 1 (`administracion`, `ventas`, `identidad`). Sólo se admite una ficha `presentada`. Un reintento idéntico devuelve `repetida`. Cualquier discrepancia exige revisión humana. No se reemplazan aprobaciones. Ante cambios en la presentación o revocación, el responsable de la fuente debe retirar la validación anterior antes de reanudar el ensayo. Este adaptador no escucha cambios del CRM.

Las fuentes de control deben operar por separado del chatbot. En el caso histórico, el responsable identifica la referencia en `arm_referencias_erp`. Para [la compra como invitado](../arm159/LEEME.md), la vista `arm_pedidos_definitivos` consulta los destinos por renglón. Aporta revisiones sucesivas en `arm_primeras_compras`, sin sobrescribir evidencia. Sólo cuenta como conversión la primera compra al contado, con mercadería desde 20.000 centavos de USD, conciliada íntegramente y con el cliente correcto en el pedido definitivo. Un comprobante o un pago parcial quedan en revisión. Una reversión retira la conversión y exige verificar el caso.

Ventas aporta en `arm_pases` el historial, la próxima acción, el cupo y la aceptación para la revisión vigente del pago. El ARM mantiene la atención hasta que el vendedor receptor esté confirmado en el ERP. Se sigue la entrega hasta la recepción conforme. Una nueva revisión de pago exige revalidar el pase. La vista no altera la asignación real ni las cuentas.

## Prueba y límites

Desde la raíz del proyecto, con `MYSQL_TEST_HOME` apuntando al motor MySQL de pruebas, ejecutar `python3 scripts/guest/mysql/aislado.py scripts/guest/arm156/pruebas-oportunidad.cjs`. El ensayo simula las validaciones externas. En la réplica se deben comprobar la admisión de vendedor nulo, la exclusión de duplicados entre canales concurrentes, los índices y bloqueos de los escritores del circuito anterior y la segregación de permisos sobre las fuentes de evidencia.
