# Carrito 1.6.11 · Validación de cuenta en réplica

**16/12/2026 · Equipo de Sistemas · Sólo para pruebas aisladas**

Último cambio — Eventos de sesión y WhatsApp desde el servidor, consulta de estado, recuperación de comprobantes, validación de cuenta mediante CRM, tratamiento de errores y almacenamiento de fotos separado. Esta rama incluye la 1.6.10 completa (`9bc0228`). Usar una sola copia de la tienda.

## Preparar el ensayo

1. Usar una copia limpia y una réplica sin clientes reales. Conservar los pares de opciones de cuenta, ERP y réplica de la 1.6.10, las opciones de selección y el esquema de pruebas. En una base nueva instalar [el control de envíos](../replica1610/control.sql) una sola vez. No hay migración de esa tabla. No recrear un banco que ya tenga pendientes.
2. Activar juntos `GUEST_ACCOUNT_V165`, `GUEST_ERP_V168`, `GUEST_REPLICA_V1610` y sus tres equivalentes con prefijo `NEXT_PUBLIC_` durante compilación y ejecución. Mantener `GUEST_CART_CHECKOUT` apagado hasta verificar la identidad, el estado del pedido y la lectura del catálogo. El modo nuevo queda apagado de origen. No mezclarlo con el simulador HTTP anterior.
3. Configurar en el servidor los tres ejecutables mediante rutas absolutas. Usar `GUEST_ERP_1610_PHP` para PHP, `GUEST_ERP_1610_BRIDGE` para **puerto.php** y `GUEST_ERP_1611_EVENTS` para **evento.php** del paquete privado de pruebas. Mantener [puente.php](../replica1610/puente.php) sin cambios junto al resolvedor del paquete. El puente solo carece de la consulta histórica. Mantener el paquete fuera de la raíz web y sin permiso de escritura para la tienda. No registrar cuerpos, enlaces, códigos ni sesiones. No usar archivos del simulador en el servidor compartido.
4. Mantener la misma réplica para el alta de invitado y el servicio 1510 de `/compra/operar` con `NEXT_PUBLIC_GUEST_BRIDGE_V167=1`. El alta requiere las dos aprobaciones y queda separada de la primera compra con cuenta. Usar un solo escritor de preliminares y un único emisor de avisos conectado a un receptor de prueba. El ERP determina vendedor, condiciones, existencias y clasificación. Los mínimos locales se mantienen en USD 200 para primera compra y USD 0 para recompra verificada.
5. Preparar [Fotos en réplica](../fotos169/REPLICA_1611.md) con la misma fila de artículo y el mismo almacenamiento de prueba en ambos editores. Usar un operador individual con permisos de Fotos.

## Probar la vinculación y la recuperación

- Comprobar que el vínculo se crea después de guardar la sesión y antes de responder al navegador. Cambiar de cuenta, salir, vencer la sesión y cortar el proceso al vincularla. Una sesión anterior o sin vínculo debe quedar inutilizable.
- El emisor firmado de WhatsApp guarda primero la selección. Como no recibe la sesión del comprador, la tienda sincroniza el enlace en la primera apertura autenticada y antes de revisar. Verificar la misma referencia, titular, versión, intención y artículos al reabrir. Sin sincronización satisfactoria sólo se puede mostrar un comprobante histórico autenticado. No habilitar la compra. La selección vinculada sigue siendo de sólo lectura.
- Para el prospecto que ya tiene cuenta, el ARM de prueba solicita `accountCode` con la misma serie, titular y revisión por el canal firmado. Entregar el código del ERP únicamente por el chat de origen verificado. No reutilizar el código de invitado. Iniciar sesión, verificar los ocho dígitos y elegir **Usar mi cuenta**. Probar versión vieja, titular distinto, vencimiento y reutilización. Cortar después de la vinculación y antes de guardar el resultado local. Retomar con la misma versión anterior. Verificar una sola oportunidad histórica, salida de la bandeja de captación, vendedor y cantidades intactos.
- La consulta `estado` no cotiza. Con pedido registrado se debe recuperar su número, aun sin fila local o clasificación comercial actual. Con estado pendiente, inconsistente o inaccesible, conservar la referencia y conciliar. Un resultado vacío sin envío en curso permite pedir otra revisión. Nunca confirma ni reenvía automáticamente. Verificar además datos sobrantes, cambio de precio, stock, presentación, vencimiento y confirmaciones concurrentes.

## Aceptación en réplica

Repetir con los [20 códigos de ensayo](../whatsapp/arm/selecciones.json) en cuatro operaciones de 83 unidades y USD 205 cada una. Usar datos sintéticos y comparar cantidades y totales por código.

| Caso | Resultado esperado |
|---|---|
| Web con vendedor humano | Interrumpir la respuesta tras el registro. Recuperar el mismo comprobante. |
| WhatsApp con vendedor humano | Sincronizar dos veces. Confirmar una sola vez. |
| Web con ARM | Mantener al ARM en la recompra sin crear una nueva captación. |
| WhatsApp con ARM | Cortar tras el registro. Reabrir el enlace y recuperar el número original. |

Por operación, comprobar en el ERP un preliminar, 20 líneas, una reserva por cantidad solicitada, un comprobante y un único aviso por destinatario previsto. Verificar que el ARM siga en las estadísticas y quede fuera de todas las liquidaciones de comisiones. Verificar las cinco posiciones de Fotos, edición simultánea, conflicto 409, relectura y un evento por guardado. Informar el primer bloqueo por caso sin datos de clientes.

## Repetir las pruebas locales

Node 24, dependencias del proyecto, MySQL 8.4 desechable, Playwright y Chrome. Indicar `MYSQL_TEST_HOME`, `NODE_PATH` y, si corresponde, `CHROME_TEST_PATH`. Ejecutar desde la raíz de una copia aislada sin archivos de entorno.

```sh
node scripts/guest/erp/ensayar.cjs
node --test scripts/guest/erp168/ensayo.cjs
node --test scripts/guest/replica1611/whatsapp.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/replica1610/sesiones1611.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/replica1610/casos.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/fotos169/mysql.cjs
node scripts/guest/fotos169/panel.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky --cuenta --replica1610
```

La tienda emite los eventos. El banco sustituye el servicio externo con un proceso ficticio. No entrega mensajes, liquida comisiones ni sube imágenes externas. Para probar el recorrido anterior, repetir el último comando sin `--replica1610`.

## Reversión

Cerrar las confirmaciones, pausar los dos editores y conciliar los envíos inciertos con el ERP. Conservar borradores, comprobantes, pedidos, reservas, referencias, sesiones revocadas, fotos y auditorías. Volver a la compilación y configuración anteriores en conjunto. Mantener apartados los borradores nuevos incompatibles con la versión anterior y no reabrir hasta probar con sesiones nuevas. Esta rama no autoriza el pase a producción.
