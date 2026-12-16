# Carrito 1.6.10 · Ensayo de cuentas desde la tienda

**16/12/2026 · Equipo de Sistemas · Uso exclusivo en réplica**

Último cambio — Se unieron [cuentas 1.6.8](../erp168/LEEME.md) y [Fotos 1.6.9](../fotos169/LEEME.md). Esta entrega incluye ambas ramas. Usar una única copia. El modo nuevo viene apagado.

> Para la 1.6.11 usar la [guía actual de integración y reversión](../replica1611/LEEME.md). Las instrucciones siguientes son históricas y corresponden a la 1.6.10.

## Qué se puede probar

La tienda usa la revisión y el comprobante del servicio de cuentas. Para web se presenta la referencia del carrito, códigos y cantidades. Para WhatsApp se consulta la selección ya guardada y vinculada en el ERP mediante su referencia y versión. La confirmación necesita un clic, conformidad explícita, prueba y vencimiento vigentes. Se preserva el mínimo de USD 200 en primera compra y de USD 0 en recompra según la clasificación verificada. Una clasificación ausente bloquea el ensayo.

El envío se controla en MySQL de laboratorio. Los estados locales sirven para bloquear reenvíos y recordar el acuse. La sesión sólo acredita quién está conectado. Si se pierde la respuesta, comprobar el envío anterior pide una revisión expresa por la misma referencia. Una nueva cotización o un estado ambiguo mantienen el bloqueo. Revisar puede renovar la cotización. Hace falta una consulta independiente de estado del pedido para resolver casos sin acuse, incluidos los históricos. No borrar el control de entrega, regenerar el enlace ni crear otra referencia para resolver un pendiente.

La tienda deja al ERP las condiciones, disponibilidad, vendedor y registro comercial. Ante diferencias se requiere revisar otra vez. Para cambiar una selección de cuenta de WhatsApp, pedir otra al responsable cuando se haya descartado un cierre pendiente. El paso de prospecto a cuenta requiere sincronizar la validación del enlace en el ERP. Un código verificado únicamente en la tienda no acredita ese paso.

## Prueba autocontenida

Usar una copia limpia sin archivos de configuración, Node 24, dependencias del proyecto, Playwright, Chrome y MySQL 8 de ensayo. Definir MYSQL_TEST_HOME para la distribución local, NODE_PATH para los módulos de ensayo y CHROME_TEST_PATH si cambia el ejecutable de Chrome. PHP 8.3 CLI permite ensayar el adaptador por separado.

```sh
node scripts/guest/erp/ensayar.cjs
node --test scripts/guest/erp168/ensayo.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/replica1610/casos.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky --cuenta --replica1610
php scripts/guest/replica1610/prueba-puente.php
python3 scripts/guest/mysql/aislado.py scripts/guest/fotos169/mysql.cjs
node scripts/guest/fotos169/panel.cjs
```

El recorrido compila Next, usa Chrome y un MySQL temporal sin TCP. Reemplaza el ERP y el envío por WhatsApp con datos sintéticos. Genera cuatro selecciones de 20 códigos, 83 unidades y USD 205 cada una. Se corta la respuesta de web con vendedor humano y WhatsApp con ARM después de registrar en el simulador. Debe poder recuperarse el número tras recargar la página. El banco de fallas verifica además seis confirmaciones concurrentes, sesión, clasificación, precio, disponibilidad, múltiplo, vencimiento y cruce de referencias. El ensayo de Fotos usa almacenamiento simulado y contrasta los dos editores sobre la misma ficha. Ninguna de estas pruebas acredita cambios en un ERP externo.

## Conexión privada a preparar en la réplica

1. Mantener la aplicación de ensayo aislada y las dependencias de la versión anterior. Instalar [control.sql](control.sql) sólo en una base de ensayo nueva. No reinicializar un banco con pendientes. Configurar los pares GUEST_ACCOUNT_V165, GUEST_ERP_V168 y GUEST_REPLICA_V1610 y sus equivalentes NEXT_PUBLIC_ en 1 antes de compilar y arrancar. Conservar las opciones de catálogo, selección y cuenta del banco. Mantener GUEST_CART_CHECKOUT desactivado hasta verificar identidad y lectura. Un par incompleto impide usar el modo de cuentas.
2. Copiar [puente.php](puente.php) en un directorio privado del servidor, fuera de la raíz web y sin permiso de escritura para la tienda. Indicar las rutas absolutas al archivo y al intérprete PHP en GUEST_ERP_1610_BRIDGE y GUEST_ERP_1610_PHP. El transporte propuesto usa un proceso local por consulta, con JSON por entrada y salida estándar. Sólo el banco automatizado sustituye el archivo por un doble de prueba. No exponer PHP por HTTP.
3. El administrador de la réplica debe aportar junto al puente un archivo privado **resolver.local.php** que devuelva una función. Recibe únicamente la huella hexadecimal de una sesión local vigente. Debe resolver un vínculo creado y revocable en servidor, verificar la identidad de ambos lados, la vigencia y el aislamiento, y devolver un arreglo con isolated igual a true, customerId entero, purchase igual a first o repeat, session del ERP y service con el método operar(ruta, cuerpo, sesión). El ID solicitado se utiliza sólo para contrastar. Una sesión de tienda por sí sola no da acceso al ERP. Rotar y revocar el vínculo al salir, al vencer o cambiar de cuenta. Nunca enviar al navegador la sesión del ERP, incluirla en el cuerpo comercial ni guardarla en Git. Falta acordar con el ERP el ciclo de estos vínculos, la clasificación y la autenticación entre servidores.
4. Probar primero con cuentas de recompra ya verificadas. Para WhatsApp registrar previamente la misma referencia, titular, versión y selección en el ERP. Hasta sincronizar ambos lados, edición, migración y renovación de esas selecciones quedan restringidas. Para el alta web de invitados usar NEXT_PUBLIC_GUEST_BRIDGE_V167=1 y el servicio del mismo origen /compra/operar con el contrato 1510. Evitar un segundo controlador del formulario. El alta web local queda bloqueada en el modo nuevo. El circuito de invitados por WhatsApp se prueba por separado.
5. Acordar con el ERP el formato definitivo de los errores y la consulta autenticada del estado de una operación por canal, titular, referencia y selección. Distinguir sin registro confirmado, pendiente y registrado. Validar la clasificación de primera compra con cuenta antes de habilitarla.

## Aceptación en réplica y vuelta atrás

| Canal y cuenta | Comprobar en el ERP |
|---|---|
| Web y WhatsApp con vendedor humano | Mantener al vendedor. Un preliminar, reserva, acuse y un aviso por destinatario para cliente y vendedor. |
| Web y WhatsApp con ARM | Mantener ARM, sin alta ni recaptación. Un preliminar, reserva, acuse y avisos a cliente y Ventas. Contrastar comisiones y estadísticas. |
| Ambos canales | Variar precio y stock, agotar la última unidad en paralelo, vencer la prueba, cambiar de sesión, confirmar en paralelo y cortar la respuesta. Recuperar el mismo número sin duplicación. |
| Invitado | Doble aprobación antes de liberar. Revisar también la primera compra con cuenta como caso distinto. |
| Fotos | Edición compartida de portada y galería. La segunda escritura con versión vieja debe recibir 409. Releer y comprobar permisos y auditoría. |

Ante un fallo, registrar canal, caso y primer paso fallido sin datos de personas o sesiones. Detener confirmaciones, conciliar todos los pendientes y conservar los comprobantes. Para volver atrás, restaurar la compilación y opciones anteriores, sin mezclar borradores de distintos circuitos ni eliminar tablas. Esta entrega no habilita producción.
