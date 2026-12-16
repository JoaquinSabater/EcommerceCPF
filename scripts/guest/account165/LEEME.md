# Carrito de invitados 1.6.6 · Acceso de clientes y pedidos existentes

**16/12/2026 · Sistemas · Prueba en réplica aislada · Validación técnica**

Último cambio — [Recompras por web y WhatsApp](../recompra166/LEEME.md) con vendedor humano o ARM, registro por operación y aviso interno según el responsable.

## Preparar la prueba

Usar una copia nueva a partir de esta rama. Incluye la 1.6.5, la [1.6.4](../browse164/LEEME.md) y los cambios anteriores. Base 528b7eb. Cotejar las adaptaciones locales del subdominio y conservar la base anterior para volver atrás. No reemplazar producción. No se necesitan credenciales reales ni envíos a clientes.

1. Mantener las opciones de la 1.6.4 y las tablas de prueba del carrito, los acuses, la selección WhatsApp y la bandeja ARM. Usar las vistas y protecciones de la 1.6.6. Instalar una vez en la copia [sesion.sql](sesion.sql), [acuses.sql](../recompra166/acuses.sql), [avisos.sql](../accountNotices165/avisos.sql) y [bandeja.sql](bandeja.sql). No se alteran clientes, pedidos ni vistas originales del ERP para preparar el ensayo.
2. Habilitar `NEXT_PUBLIC_GUEST_ACCOUNT_V165=1` al compilar y `GUEST_ACCOUNT_V165=1` en servidor, siempre juntas. Requiere HTTPS del mismo origen, la configuración de sesiones del laboratorio y una base temporal con red desactivada. La corrección de las alertas es independiente de estas opciones. Las reglas comerciales se vuelven a comprobar en el ERP.
3. Para los pendientes de captación, consultar `arm_bandeja_165` en la réplica. Excluye las selecciones de WhatsApp retomadas por una cuenta existente sin borrar la oportunidad original. Conservar la referencia de la serie si se archivan los borradores y conciliar antes de purgar. La consulta histórica `arm_bandeja` se conserva. El ERP debe adoptar el filtro en su bandeja operativa para evitar otro contacto como prospecto.
4. Verificar el [registro de avisos](../accountNotices165/LEEME.md). Un pedido para una cuenta existente prepara un aviso para el cliente y otro para su vendedor humano o, si mantiene al ARM, para el responsable de Ventas. Ambos se registran en la misma transacción. El adaptador del ERP debe resolver los contactos autorizados y deduplicar por entrega. Usar únicamente el receptor simulado. No habilitar transmisiones reales ni duplicar los canales que el ERP ya atiende.
5. La [medición de concentración](../concentration165/LEEME.md) es interna. Adaptar la fuente de movimientos en réplica y cotejar sus totales con el ranking de 14 días completos. La tienda prescinde del campo histórico de dispersión incluso si sigue en cero.

## Criterios de aceptación

- **Ingreso desde cabecera.** En celular y escritorio armar una selección, ingresar con CUIT o DNI y contraseña, cerrar y volver a abrir. Un ingreso fallido conserva los artículos. Una sesión iniciada se identifica con el ícono de usuario verificado. Ingresar no confirma el pedido. La sesión nueva del carrito dura 30 minutos, no amplía la sesión de la tienda clásica ni concede acceso para administrar la cuenta. Se valida de nuevo en cada operación.
- **Identidad.** Al revisar la ficha completa se cotejan CUIT normalizado y coincidencias de contacto. Un dato repetido deriva a verificación. No mostrar el titular ni reemplazar su información con lo escrito como invitado. La revisión de la cuenta exige contraseña, una ficha habilitada inequívoca y las condiciones vigentes. Un CUIT solo, una ficha duplicada o una cuenta inhabilitada nunca habilitan la compra. Si no hay contraseña, usar el proceso de recuperación validado por la empresa.
- **Compra web.** Abrir «¿Ya sos cliente? Ingresá», cancelar y volver. Probar con un cliente que tiene recompra habilitada y luego con un pedido de 20 códigos. Revisar stock, cantidades, precio y mínimo de la cuenta. Confirmar expresamente y repetir tras una pérdida de conexión. Debe quedar un preliminar, un acuse y dos avisos sin crear una nueva ficha ni cambiar el vendedor. Una cuenta nueva mantiene los controles de Ventas y Administración.
- **WhatsApp.** Abrir el enlace de prospecto, verificar el código del chat y usar la opción de cliente existente. Se exige sesión por contraseña y que el CUIT normalizado del CRM coincida con el del cliente. Comprobar primero una discrepancia y luego el caso válido. Si ya se pidió un alta o existe un preliminar pendiente, corresponde conciliación humana. La vinculación no genera captación ni comisión nueva para el ARM. Revisar el pedido antes de confirmarlo y volver a abrir el enlace.
- **Regresión.** Repetir el caso de los 20 protectores, las conversiones parciales 12 y 8, el control de faltantes y las búsquedas Silky por A20, A30 y A20/A30. Verificar los cinco recomendados sin avisos de concentración. Registrar duración de búsquedas amplias y de la consulta de identidad con el catálogo real en réplica. Evaluar índice normalizado para CUIT si la búsqueda requiere recorridos completos.

## Reproducción en laboratorio

Con las dependencias de la 1.6.4, Chrome y MySQL 8 de ensayo en `MYSQL_TEST_HOME`, desde la raíz de la copia sin archivos de entorno, ejecutar

~~~sh
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky --cuenta
node --test scripts/guest/contrato166/conciliar.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/recompra166/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/concentration165/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/accountNotices165/pruebas.cjs
~~~

Solicitar enlace de prueba, revisión usada y resultados agregados. Sin claves ni datos de clientes en los informes.

## Recuperación

Pausar confirmaciones, desactivar ambas opciones de cuenta y recompilar. La base con acuses de recompra bloquea los cierres por el circuito anterior de cuentas. Para retirar toda la entrega, volver a la copia anterior en un entorno separado y mantener su corrección de alertas. Preservar los registros de pedidos, acuses, avisos, referencias de selecciones retomadas y la exclusión de captación. Conciliar los borradores ya vinculados antes de servirlos con una versión anterior. No borrar las tablas ni repetir entregas pendientes.
