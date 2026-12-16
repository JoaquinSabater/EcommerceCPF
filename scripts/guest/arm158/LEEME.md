# Carrito 1.5.9 · Alta de invitado y carrusel de diseños

> Documento histórico. En esta rama rige la [guía 1.5.10](../arm1510/LEEME.md). Usar sus comandos y sus criterios de aprobación y conversión.

**15/12/2026 · Responsable funcional Dirección · Ensayo técnico Sistemas · Validación funcional Ventas y Administración**

Último cambio — La [guía de la 1.5.9](../arm159/LEEME.md) reemplaza el contrato de conversión de la 1.5.8. El enlace entre un preliminar y los definitivos se consulta en cada renglón. La carpeta arm158 conserva las rutas de alta, aprobación y carrusel. Usar sólo esta rama sobre una copia nueva, con las funciones apagadas por defecto.

## Reproducir las pruebas locales

Usar un clon limpio sin archivos de entorno ni conexiones a producción. Seguir [los requisitos de la tienda](../erp/GUIA.md) para Node 24, dependencias, Chrome, Playwright, Python, OpenSSL y MySQL 8.4 local. Ejecutar por separado desde la raíz.

~~~sh
node --test scripts/guest/arm159/*.test.cjs scripts/guest/arm158/*.test.cjs scripts/guest/arm157/*.test.cjs scripts/guest/erp/arm.test.cjs scripts/guest/differences/pruebas.cjs scripts/guest/whatsapp/arm/bridge.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm158/pruebas.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/arm157/pruebas-pase.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm159
~~~

La última orden prepara y descarta una tienda HTTPS local, ejecuta el recorrido anterior y luego las dos vías nuevas con distintos comercios ficticios. El adaptador de WhatsApp, las imágenes y los usuarios se simulan. El navegador y la base son reales de laboratorio. El ensayo no se conecta a Meta ni a canales de facturación. Las capturas se generan en `scripts/guest/whatsapp/`. Los números e identificadores de las muestras sólo existen para la prueba.

## Qué se valida

| Paso | Criterio de aceptación |
|---|---|
| Catálogo | Elegir una subcategoría. Una miniatura por ítem visible con stock. Al tocarla aparecen los modelos disponibles y se puede seguir buscando por texto o código. Probar flechas, desplazamiento táctil, teclado, «Todos», diseño sin foto y conservación de cantidades. Confirmar la equivalencia entre ítem y diseño con el catálogo de la réplica. |
| Entrada | Desde la web directa elegir «Comprar como invitado». Desde el enlace de WhatsApp verificar primero el código del titular. Las cuentas existentes siguen su circuito. La tienda no solicita una contraseña al invitado. |
| Ficha | Verificar el formato de razón social, CUIT, persona de contacto, teléfono, correo, localidad, provincia, domicilio y código postal. Las coincidencias con cuentas o altas pendientes quedan para revisión, sin tomar la cuenta anterior. La validación de formato no acredita identidad. |
| Revisión | Volver a validar productos, cantidades, múltiplos, precios, lista y stock. Comprobar mínimo, destino y conformidad explícita. El envío se cotiza aparte. Corregir la dirección invalida la aceptación previa. Revisar también cambios entre la consulta y el envío. |
| Confirmación | Un solo cliente inhabilitado sin acceso, un preliminar, su detalle y un acuse por intención. El ARM conserva la captación y el vendedor técnico queda en la operación. Reintentar desde el mismo enlace o pestaña y recuperar el número. El formulario no se guarda en la URL ni en el almacenamiento de la tienda del navegador. |
| Bloqueo | Probar cero y un visto bueno en ambos órdenes, identidad ajena, vencimiento, observación y rechazo. Bloquear el alta y el enlace. El ERP debe impedir la emisión por vías alternativas antes de habilitar. |
| Dos aprobaciones | Permiten habilitar al cliente en una acción separada. Comprobar que el ERP convierte 12 y después 8 renglones. Revisar precios y disponibilidad por renglón. Consultar con el mismo acuse después de cada acción. |
| Seguimiento | Mantener separado el pago conciliado, la conversión comercial, el pase a cartera y la recepción. Repetir el [contraste de comisiones y estadísticas](../arm157/contraste.md) con los mismos documentos antes y después del pase. |

## Preparación de la réplica

**1.6.7 · Identidad del ARM.** Conservar el valor de `vendedores.excluir_informes` que use el ERP. La reserva activa debe corresponder al único vendedor con el nombre exacto **ARM – Captación Digital**. El indicador de informes no concede permisos ni determina comisiones. En la muestra descartable, probar con 0 y 1 y contrastar la atribución y los informes por separado.

La barrera conserva el contrato 1510. Ese número por sí solo no acredita la actualización. Preparar una copia limpia con los procedimientos `arm158_firmas` y `arm158_comprobar` y el disparador `arm158_preliminar_i` de esta rama. Las vistas de revisión y pendientes conservan su definición.

1. Preparar una copia nueva y descartable, sin datos personales reales, tareas, TCP ni canales de salida. Verificar que la estructura de referencia coincida con el ERP de prueba. Conservar el control anterior de manera independiente. No cargar los generadores de datos del banco en el ERP.
2. Seguir la preparación técnica de la 1.5.7 en esta rama. Incluir las tablas de selección, oportunidad y atribución de la rama nueva. `arm_oportunidades` y `arm_cierres` admiten el canal web. Reservar el vendedor técnico antes de instalar la barrera. La variante sin vendedor se prueba en otra base.
3. Comprobar primero las [condiciones de la réplica](../arm159/LEEME.md). Usar sólo el campo nativo de cada renglón. Si falta, no cambiar la estructura para superar el control.
4. Con la conexión de ensayo por socket de la guía del ERP, ejecutar `node scripts/guest/arm158/instalar.cjs --verificar`. El comando controla la estructura en lectura. Si es compatible, ejecutar `node scripts/guest/arm158/instalar.cjs --instalar` sólo en la copia de ensayo. Instala tablas, vistas, controles de escritura y procedimientos de verificación. Si encuentra estructuras previas incompatibles o falla a mitad de la instalación, descartar la copia y repetir con una nueva. La tienda consulta `arm_barrera` sin necesitar privilegios de administración.
5. Para probar las dos entradas, conservar el modo técnico de 1.5.7, la lista habilitada para mostrar precios y la configuración del puente de WhatsApp. Usar `GUEST_DETAIL_V159=1` y `GUEST_PENDING_V158=1` en servidor y `NEXT_PUBLIC_GUEST_PENDING_V158=1` en compilación. Para el carrusel, activar `NEXT_PUBLIC_GUEST_DESIGNS_V158=1` con búsqueda, fichas y galería. Las variables públicas requieren recompilar el cliente.
6. Probar únicamente los roles ya autorizados en esa copia. La tienda queda sin facultad de aprobar, habilitar, emitir o alterar los registros. El alta de comercio web se identifica en `arm_ingresos_web` en el banco. El adaptador del CRM debe cotejar esa referencia con el prospecto real antes de cualquier integración. El flujo de WhatsApp toma la referencia de la oportunidad verificada. La sesión web y el enlace son independientes.

## Cómo revisar y aprobar una solicitud de ensayo

La prueba reproduce la validación con un adaptador local. La pantalla de validación del ERP y sus controles de acceso requieren integración por Sistemas. No se crean usuarios ni se dan permisos. En `cpf_carrito_ensayo`, el padrón `arm_validadores` debe identificar por separado dos sesiones autorizadas de prueba, una para cada rol. El adaptador coteja la identidad de conexión `arm158_u_<usuario_id>` y el rol activo. Si la instalación usa otra identidad, detener el ensayo manual y preparar su adaptación privada.

El módulo [validar.cjs](validar.cjs) acepta una entrada JSON por la entrada estándar y ofrece tres operaciones locales.

- `--listar` recibe `usuario_id` y `rol` con valor `ventas` o `administracion`. Devuelve número, revisión, huella y estado.
- `--ver` agrega `pedido_id`, `revision` y `huella`. Muestra la ficha y los artículos en terminal interactiva. Conservar la ficha sólo en el entorno habilitado.
- `--validar` agrega `decision`, `referencia` única de 32 caracteres hexadecimales y `vence`. Las decisiones posibles son `aprobar`, `observar`, `rechazar` y `revocar`. Sólo la aprobación lleva vencimiento futuro en milisegundos Unix. Las demás usan `null`. Cada usuario debe revisar la misma ficha y decidir dentro de sus facultades. Una repetición idéntica conserva el primer registro.

Una observación, un rechazo o una revocación bloquean esa solicitud. La revisión conservada no se sobrescribe. Resolver las correcciones con el responsable antes de abrir otra solicitud. Separar datos de prueba de los registros reales y evitar cualquier envío de fichas al repositorio.

**Límite de esta validación.** La prueba aislada cubre las tablas y vías representadas en el banco. En la réplica, comprobar todas las rutas de guardado, reservas, selección por usuario de sesión, autorizaciones, emisión, cobros y logística. Probar que bloquear el preliminar también lo excluya de los procesos que calculan compromisos, comprobantes, despacho y estadísticas. Verificar las correspondencias entre vendedor, prospecto y cliente y las exclusiones del registro técnico. Enviar sólo resultados y bloqueos sin datos de clientes.

**Retiro.** Suspender enlaces y confirmaciones, reconciliar los acuses y las solicitudes abiertas, preservar la evidencia y descartar la copia de ensayo. Para regresar a la versión anterior usar una copia limpia de `3974711` con su esquema ficticio independiente, nunca su instalador sobre la réplica nueva. Mantener las barreras hasta cerrar la prueba. Esta rama no autoriza desplegar ni modificar comisiones.
