# Carrito 1.6.7 · Pedido rápido por diseño y compatibilidad del ARM

**16/12/2026 · Sistemas · Solo para una réplica aislada**

Último cambio — Índice alfabético del surtido disponible, filtros coordinados, identidad del ARM independiente de la visibilidad en informes y adaptador opcional para el alta web de prueba.

Base acumulada 1.6.6 (`1670ad6`). Usar una sola copia. Mantener el control 1.6.6 en otro entorno para comparar. La rama no requiere dependencias nuevas.

## Preparar la prueba

1. Usar el [laboratorio](../erp/GUIA.md) con Node 24, Playwright, Chrome, Python, OpenSSL y MySQL 8.4 por socket local. Directorio sin archivos de entorno, datos ficticios y sin envíos, tareas externas ni emisión fiscal. Configurar `MYSQL_TEST_HOME` para el motor temporal.
2. Para una tienda de réplica, mantener los requisitos de [búsqueda](../browse164/LEEME.md), [cuentas](../account165/LEEME.md) y [recompra](../recompra166/LEEME.md). Compilar y servir juntos los dos lados de cada opción. Revisar en especial `NEXT_PUBLIC_GUEST_QUICK_V160=1`, `GUEST_QUICK_V160=1`, `NEXT_PUBLIC_GUEST_BROWSE_V164=1` y `GUEST_BROWSE_V164=1`. Con la exploración apagada sigue disponible la vista anterior por páginas.
3. Mantener el indicador de informes del ERP. El vendedor técnico requiere ID reservado y activo, nombre exacto y único, cuenta habilitada y dictamen vigente. La tienda no modifica el indicador ni liquida comisiones. Contrastar en el ERP los totales digitales, la atribución individual y la liquidación por separado.
4. Preparar una copia limpia de ensayo con [los controles de la rama](../arm158/LEEME.md) para firmas, comprobación y alta. No superponerlos a una instalación existente. Contrastar las definiciones con las del ERP antes de una integración. El número de protocolo 1510 se mantiene. Conservar comprobantes y avisos previos para conciliación.

## Ejecutar desde la raíz

~~~sh
node scripts/guest/erp/ensayar.cjs
node --test scripts/guest/contrato166/conciliar.test.cjs scripts/guest/arm157/*.test.cjs scripts/guest/arm158/*.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm157/pruebas-pase.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm158/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm158/pruebas-bloqueo.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/erp/tecnico.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/recompra166/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/accountNotices165/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/concentration165/pruebas.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock --avisos --silky --cuenta
~~~

## Qué cotejar

- Buscar «funda silicona» en Todos y Pedido rápido. La muestra reúne 19 diseños y 284 códigos. La categoría Protectores silicona contiene 13 y 182. En otra lista cotejar contra las coincidencias disponibles del mismo corte. El título comercial define el orden A–Z, el número identifica el diseño y los modelos siguen el orden natural por marca. Con hasta 24 variantes, los grupos aparecen abiertos. Por encima de 24 se ven todos los diseños cerrados y cada uno carga sus variantes en lotes de hasta 120. Ver productos conserva el orden comercial.
- Elegir Silky 2.0 en el selector y en la tira de fotos. Cambiar entre A20 y A30. El código compartido debe conservar una única cantidad al alternar vistas. Revisar móvil y escritorio. Medir tiempos sobre la réplica. Comprobar aparte hasta cinco recomendaciones, tres por unidades y dos adicionales por facturación de los 14 días completos anteriores en Buenos Aires. Sin ventas verificables se omiten.
- Probar el alta y la aprobación de dos personas. Repetir con el indicador de informes en 0 y en 1 en muestras distintas. Una reserva desactivada, duplicada o renombrada debe bloquear la operación. Las conversiones parciales mantienen el vínculo por línea.
- Con cuentas habilitadas, repetir web y WhatsApp con vendedor humano y con ARM. Verificar cuatro preliminares, cuatro acuses y ocho avisos únicos, incluyendo pérdida de respuesta y reintentos. Los destinos son titular y vendedor, o titular y Ventas. Cotejar fuera del carrito las [estadísticas y comisiones](../arm157/contraste.md). Usar [verificarLote](../contrato166/lote167.cjs) con las observaciones normalizadas del [ensayo](../contrato166/conciliar.test.cjs), incluyendo informesAntes e informesDespues para el ARM. Solo acepta evidencia del lote de 20 códigos, 83 unidades y USD 205 por pedido. No conectarlo a datos reales.

## Conector del alta web

Desactivado por defecto. En un segundo ensayo, tras comprobar que la réplica provee `POST /compra/operar` en el mismo origen HTTPS, compilar con `NEXT_PUBLIC_GUEST_BRIDGE_V167=1`. La ruta debe ser atendida por el conector del ERP con su sesión y sus controles de origen. La tienda no la publica. Usar un solo escritor por operación y el mismo catálogo, padrones y stock. El adaptador consulta estado, revisa y confirma tras la aceptación. Ante una respuesta incierta verifica el estado antes de permitir otro envío. Conciliar manualmente si se perdió la sesión. Verificar el enlace de faltantes con el pedido en la réplica.

Las pruebas del adaptador simulan respuestas. El alta por WhatsApp y las cuentas existentes conservan sus rutas actuales. Para integrar cuentas con el conector externo se requieren acciones y ejemplos de sesión autenticada, revisión, confirmación y recuperación por operación, incluidos el enlace de WhatsApp y el cotejo de identidad. No enviar cuentas al alta de invitados. Validar esas operaciones en conjunto antes de habilitarlas.

## Reversión

Pausar las confirmaciones de ensayo. Conciliar primero las respuestas inciertas, acuses y avisos en la versión que los creó. Retirar la opción del adaptador, recompilar y volver al entorno de control 1.6.6 con su propia base. Conservar la copia de prueba y la evidencia. No borrar registros, reenviar pedidos ni cambiar el indicador del ERP.

## Fotos desde el administrador

**1.6.7 · Segunda revisión · 16/12/2026 · Sistemas**

Usar el administrador de la tienda con una cuenta administrativa existente que haya ingresado con contraseña. El acceso del comprador y el rol técnico ARM no habilitan la edición. Esta función no crea cuentas, no muestra claves ni cambia permisos.

1. Antes de compilar en una réplica, comprobar las cinco columnas de fotos en `item_detalle`, la relación con `items.id` y las restricciones para una ficha nueva. Una ficha ausente requiere que la base permita insertar solo el ID y la foto. Con dos fichas para el mismo ítem se bloquea la edición. Verificar que el almacenamiento de prueba y el lector del catálogo apunten al mismo espacio de imágenes de prueba, sin usar recursos reales.
2. Ambas opciones están apagadas por defecto. En una copia aislada habilitar `NEXT_PUBLIC_ADMIN_PHOTOS_V167=1` al compilar y `ADMIN_PHOTOS_V167=1` en servidor. Mantener la configuración del proveedor en el servidor. Requiere HTTPS del mismo origen, incluidas las peticiones detrás del proxy. Si el proveedor de prueba no está disponible, usar los simuladores locales.
3. Ir a **Administración → Gestión de Items**. Buscar por nombre o por el ID exacto precedido por #. En **Fotos**, cotejar el ID y el nombre. Cargar primero la portada y luego hasta cuatro fotos de galería, una por vez. Se aceptan JPEG, PNG y WebP de hasta 5 MiB. Antes de guardar, revisar la posición, la foto actual y la vista previa. El cambio corresponde al ítem completo, incluidas sus variantes. Una portada que referencia otra posición refleja sus cambios.
4. Actualizar y abrir Pedido rápido, Ver productos y el detalle del mismo ítem. Cotejar portada, orden y resolución, sin cambios en precio, texto, stock ni disponibilidad. La imagen por sí sola no habilita la venta. Simular dos editores, una sesión sin permisos y una respuesta perdida. Ante un conflicto, volver a consultar antes de elegir otra vez el archivo.
5. Para retirar el editor, apagar ambas opciones y recompilar. Conservar las referencias anteriores en la copia de control. Cada carga usa un nombre nuevo. Si se interrumpe el guardado después de la carga, puede quedar un archivo sin vincular. Conciliar con el catálogo antes de cualquier limpieza. El editor no borra archivos.

Pruebas independientes sin almacenamiento externo, con las dependencias de laboratorio indicadas arriba

~~~sh
node --test scripts/cart-guest-admin167.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/pedido167/fotos-mysql.cjs
node scripts/guest/pedido167/fotos-ui.cjs
~~~
