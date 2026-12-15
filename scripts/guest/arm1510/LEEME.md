# Carrito 1.5.10 · Alta y primera compra

**15/12/2026 · Responsable técnico Sistemas · Validación funcional Ventas y Administración · Base 1.5.9, revisión dd7f458**

Último cambio — La ficha admite catorce datos y conserva la aceptación original. La referencia del CRM queda separada de la oportunidad. El simulador del ERP habilita al cliente al aprobar ambas áreas y genera un pedido solicitado cuando pasan los controles. Se conserva la conversión por tandas de la 1.5.9 y el carrusel de la 1.5.8.

Esta rama reúne las entregas anteriores. Usarla sola para reproducir el contrato en un laboratorio nuevo. La integración privada con el ERP y el canal de entrada siguen a cargo de Sistemas.

## Reproducir en local

Usar un clon limpio sin archivos de entorno, credenciales, datos reales ni servicios externos. Instalar las dependencias del proyecto con el archivo de bloqueo de pnpm. Se necesitan Node 24, Python 3.9 o posterior, OpenSSL, Chrome, Playwright y MySQL 8.4 local con socket Unix. Definir MYSQL_TEST_HOME con la distribución que contiene bin/mysqld y, si corresponde, CHROME_TEST_PATH. Ejecutar desde la raíz.

~~~sh
node --test scripts/guest/arm159/*.test.cjs scripts/guest/arm158/*.test.cjs scripts/guest/arm157/*.test.cjs scripts/guest/erp/arm.test.cjs scripts/guest/differences/pruebas.cjs scripts/guest/whatsapp/arm/bridge.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm158/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm156/pruebas-oportunidad.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm157/pruebas-pase.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510
~~~

Las pruebas crean bases efímeras sin TCP ni eventos. El navegador trabaja sobre HTTPS local y sustituye el adaptador MySQL de la tienda y dos rutas ajenas. El último comando activa explícitamente la ficha nueva con GUEST_PROFILE_V1510 y las protecciones anteriores sólo en el proceso de prueba. El puente simula WhatsApp. Las capturas se guardan en scripts/guest/whatsapp. No reutilizar esa compilación ni ejecutar instaladores, archivos de esquema o simuladores en el ERP real.

## Contrato y verificaciones

1. **Ficha.** El formulario presenta razón social, CUIT, contacto comercial, teléfono, correo, domicilio, provincia, localidad, código postal, nombre, apellido e IVA. Al elegir provincia y localidad también conserva ambos identificadores. La condición fiscal se elige del padrón sin valor inicial. Al cambiar la provincia se borra la localidad. GET /api/invitado/catalogos entrega provincias e IVA. Con provincia_id devuelve sólo las localidades de esa provincia. Probar ciudades homónimas, un ID fiscal inexistente y una modificación del padrón entre revisión y envío.
2. **Confirmación.** El servidor vuelve a validar el padrón y exige la misma ficha normalizada, selección, precio y vigencia. La solicitud se inserta con el JSON íntegro y la evidencia original. MySQL deriva las cinco columnas nuevas. El código postal permanece en el JSON. Una corrección operativa autorizada antes de la primera firma invalida la vista anterior del validador. El acuse original sigue recuperable. Para completar una solicitud de nueve claves se requiere un vínculo previo conciliado con el CRM.
3. **Origen.** La web crea el prospecto o vincula una coincidencia única sin convertir, con el vendedor técnico y sin otro vínculo. WhatsApp requiere un mapa de confianza entre oportunidad y CRM. Verificar vendedor, estado y coincidencia del CUIT, teléfono y correo antes de confirmar. Se normalizan separadores y mayúsculas. No se inventa un prefijo telefónico. Un conflicto requiere revisión humana. El formulario nunca elige vendedor, estado, permisos o crédito.
4. **Transacción.** Verificar oportunidad, CRM, cliente inhabilitado, preliminar, líneas, cierre, solicitud y acuse juntos. Comprobar el mismo intento cinco veces en paralelo, dos sesiones diferentes para un comercio y un corte antes de confirmar la transacción. Deben quedar una sola alta y un acuse accesible desde la sesión original. Comprobar la referencia de CRM en el cliente y la solicitud. El canal y el captador quedan en la oportunidad.
5. **Retención.** El preliminar ingresa con estado NULL, estado_preliminar pendiente y categoría principal 1. Estado y destino de cada línea empiezan en NULL. Confirmar esta representación en la réplica. Ni el ingreso ni una sola firma deben reservar stock. Ventas y Administración aprueban en el ERP. La tienda no firma, habilita, emite pedidos o remitos ni concede crédito.
6. **Segunda aprobación.** Con datos válidos el ERP habilita al mismo cliente. Si pasan los controles comerciales genera un solo solicitado, aun al repetir la segunda firma. Con precio distinto o stock insuficiente conserva la cuenta habilitada y retiene el preliminar sin sustituir el precio aceptado. Un precio nuevo exige una nueva conformidad. El simulador restablece el valor original para ensayar el pase por tandas.
7. **Seguimiento.** El carrito consulta arm_pedidos_definitivos por pedido_id y definitivo_id y contrasta los renglones con el cliente y el vendedor de origen. Un vínculo inconsistente requiere revisión. El estado processed exige la totalidad de los renglones. La conversión comercial y la conciliación de pagos siguen separadas. Un solo pago no acredita todos los documentos.

## Aceptación en la réplica privada

Repetir con la web y el enlace de WhatsApp. Medir por código la disponibilidad para otra cuenta con las funciones reales del ERP antes del ingreso, al ingresar, con cada firma y después de cada conversión. Los valores de la tabla corresponden al banco sintético. La variación de stock es acumulada respecto del comienzo de cada recorrido.

| Recorrido | Códigos de la tanda | Unidades | USD | Documentos acumulados | Variación de stock |
|---|---:|---:|---:|---:|---:|
| Ingreso, primera firma o segunda firma con diferencia | 0 | 0 | 0 | 0 | 0 |
| Conversión automática sin diferencias | 20 | 83 | 205 | 1 | −83 |
| Alternativa parcial, primera tanda | 12 | 49 | 120 | 1 | −49 |
| Segunda tanda fallida por falta de stock | 0 | 0 | 0 | 1 | −49 |
| Segunda tanda al reponer | 8 | 34 | 85 | 2 | −83 |

Probar stock justo y reversión completa del último lote sin duplicar reservas. Las tandas son de renglones completos. Fraccionar unidades de un mismo código requiere un contrato adicional. Repetir un guardado habitual ajeno al ARM y contrastar [comisiones e informes](../arm157/contraste.md). Conservar la captación digital separada de los resultados individuales.

Antes de habilitar escrituras, confirmar el canal autenticado con permisos mínimos, el mapa del CRM, el vendedor técnico y su exclusión de informes individuales, la lista vigente, los padrones de lectura, la persistencia del acuse y las validaciones privadas del ERP. El banco usa datos y funciones de stock de muestra. El sitio estático por sí solo no permite confirmar pedidos. No forzar la barrera ni modificar parámetros para superar los controles.

**Recuperación.** Si falla alguna validación, suspender el ensayo, conservar evidencia sin datos personales, conciliar los acuses y descartar la copia temporal. Para comparar con dd7f458 usar otra base aislada. No superponer esquemas ni desplegar desde esta rama.
