# Carrito 1.5.6 · Primera compra desde WhatsApp

**Cellphonefree · 15/12/2026 · Responsable de negocio Dirección · Verificación técnica Sistemas**

Último cambio — El ARM figura como captador digital de la oportunidad. El vendedor de cartera se asigna por separado. El alta administrativa conserva la selección. La conversión comercial requiere un pedido definitivo y la primera compra íntegramente conciliada.

La rama parte de la revisión `112da07` e incluye la 1.5.3, el catálogo 1.5.4 y el [enlace de WhatsApp 1.5.5](../whatsapp/LEEME.md). Usá una sola copia. Esta entrega sólo admite ensayos aislados. Las dos opciones nuevas vienen apagadas.

## Primero, comprobar la réplica

Seguí [Primera compra sin vendedor](../erp/PRIMERA.md). En una réplica descartable sin conexiones externas ni datos reales, ejecutá primero `node scripts/guest/erp/verificar-primera.cjs` y luego `node scripts/guest/erp/instalar.cjs --verificar`. Ambos controles se limitan a lectura. Si hay un bloqueo, informá tabla, campo o regla y preservá el borrador. Evitá cualquier cambio de estructura para forzar un resultado favorable. El ensayo sintético modifica exclusivamente sus propias tablas temporales.

Para la validación funcional usá un comercio ficticio nuevo y otro con preliminar legado. Documentá el resultado de cada etapa sin incluir datos identificables.

| Etapa | Resultado esperado |
|---|---|
| Captación | Una oportunidad para el comercio, origen original conservado, canal WhatsApp y captador `ARM_CAPTACION_DIGITAL`. |
| Solicitud y alta | Presentación vigente, identidad, Administración y Ventas verificadas. Un cliente vinculado al prospecto. Vendedor en NULL. |
| Selección | El mismo titular retoma los 20 códigos desde otro dispositivo. Una identidad distinta queda fuera. |
| Preliminar anterior | Si existe uno asociado al prospecto o al cliente, frenar y conciliarlo. Verificar también dos canales concurrentes. Conservar la selección y el pedido anterior. |
| Confirmación | Un preliminar del cliente sin vendedor y un único acuse. Los reintentos recuperan el mismo número. Contrastar con Mis pedidos y con el ERP. |
| Pedido definitivo | Verificar mediante el ERP de prueba pedido, facturación simulada sin emisión fiscal, cobro, conciliación, remito, despacho, informes y comisiones. Registrar el primer punto que exija vendedor. |
| Conversión y pase | Primera compra al contado, desde USD 200 de mercadería, íntegramente conciliada. Mantener la atención del ARM hasta el pase aceptado. Verificar asignación posterior, entrega y reversión. |

## Ensayo automático local

Usá una copia limpia, sin archivos de entorno. Requiere Node 24, dependencias de la tienda, TypeScript, OpenSSL, Python 3.9 o superior, MySQL 8.4 local, Playwright y Chrome. Prepará `MYSQL_TEST_HOME` y, si hiciera falta, `CHROME_TEST_PATH` según la [guía de laboratorio](../erp/GUIA.md). Desde la raíz ejecutá por separado estos comandos.

~~~sh
node --test scripts/guest/differences/pruebas.cjs scripts/guest/whatsapp/arm/bridge.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm156/pruebas-oportunidad.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm156
~~~

La última prueba compara esquemas con vendedor obligatorio y opcional. En el primero se esperan cero pedidos y 20 códigos conservados. En el segundo, luego de corregir la cotización, se esperan 20 variantes, 83 unidades y USD 205. El pago y el pase se simulan por separado en el ensayo de oportunidades. El canal de WhatsApp se reproduce con mensajes de prueba. El envío real por Meta, las pantallas del ERP y las reglas de comisiones requieren validación aparte.

## Integración y retiro

1. En laboratorio, los ensayos preparan todas las tablas de forma automática. Para un ensayo manual, tras los controles favorables, preparar una copia nueva según la guía del ERP y la de WhatsApp. Instalar una única vez [las tablas y vistas auxiliares](oportunidad.sql) en esa copia. El instalador de ERP prepara su propio esquema. Preservar el aislamiento y separar los permisos de los validadores, el adaptador y la tienda.
2. En la copia del adaptador, con `GUEST_ARM_V156=1`, enviar `register` y luego `issue` con la misma identificación de comercio y origen. El primer `issue` también admite registro conjunto. El navegador y el chat quedan fuera de estas decisiones. Ver [contrato, etapas y pase](oportunidad.md).
3. Después de la solicitud del interesado, importar la aprobación externa con `registrarAlta` y la habilitación independiente del ERP con `registrarPrimera`. Para ensayar el vínculo `bind` y la primera compra, habilitar `GUEST_ARM_WITHOUT_SELLER_V156=1` sólo sobre el esquema compatible verificado. La confirmación requiere además `GUEST_CART_CHECKOUT=1`. Las fuentes de control y el ERP deben aportar las revisiones, las bajas y las evidencias de pago. Esta versión no instala esos procesos.
4. Para retirar el ensayo, suspender la emisión de enlaces y la confirmación, desactivar primero `GUEST_ARM_WITHOUT_SELLER_V156` y después `GUEST_ARM_V156`. Conciliar los acuses dudosos antes de descartar la base efímera. Volver a `112da07` en una copia limpia con su propio esquema de ensayo. Mantener las protecciones del laboratorio. No desplegar esta compilación en producción.
