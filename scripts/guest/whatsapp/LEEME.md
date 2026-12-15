# Carrito 1.5.5 · Revisión desde WhatsApp

**Cellphonefree · 15/12/2026 · Responsable de negocio Dirección · Revisión técnica Sistemas**

Último cambio — Se vincula la propuesta comercial del ARM con la tienda de ensayo. El cliente verifica su identidad, corrige cantidades y conserva su selección al solicitar el alta. El pedido preliminar se crea con revisión y autorización de cuenta vigentes.

## Laboratorio

En una copia limpia sin .env, seguir los requisitos de scripts/guest/erp/GUIA.md. Node 24, TypeScript y dependencias de la tienda, Playwright con Chrome, OpenSSL, Python y MySQL 8.4 con MYSQL_TEST_HOME apuntando a los binarios de ensayo. Ejecutar desde la raíz del proyecto y de a un ensayo por vez.

~~~sh
node --test scripts/guest/differences/pruebas.cjs scripts/guest/whatsapp/arm/bridge.test.cjs
node scripts/guest/differences/carga.cjs
node scripts/guest/erp/ensayar.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp
~~~

El último comando levanta la tienda compilada en HTTPS local, prepara el esquema del ensayo en MySQL sin TCP y ejecuta dos contextos separados en Chrome. Usa una base efímera, la destruye al terminar y genera cuatro capturas en scripts/guest/whatsapp. El guion no instala ni modifica el esquema del ERP real. La tienda de laboratorio sustituye el conector de base y excluye las dos rutas ajenas al piloto.

## Contrato de integración

- [Adaptador para una copia del ARM 1.25.1](arm/LEEME.md). Ensayar con la salida verificada del PDF. Para repetir sin los flujos internos, se incluyen los dos mensajes con documentos generados sobre datos ficticios. Se renuevan las marcas de tiempo de prueba y se sustituye el enlace externo de la lista por example.invalid. La preparación usa el mismo adaptador de firma y el servidor local devuelve los enlaces. El mensaje permanece en memoria.
- La opción GUEST_WHATSAPP_V155 se habilita en el ensayo con --whatsapp. Requiere los controles de invitado, origen HTTPS, configuración comercial de ensayo y GUEST_ARM_SECRET independiente del secreto de sesión. Los valores de la prueba se generan en memoria. No escribirlos en archivos, código ni registros. El índice de búsqueda y los avisos al visitante se prueban con --rendimiento.
- POST /api/invitado/arm admite solo el adaptador del servidor. Cada serie tiene un titular opaco estable. La acción issue acepta de uno a veinte códigos únicos y una revisión creciente. Si ya hubo modificaciones web o una solicitud de alta, una cotización posterior queda retenida para conciliación, sin sobrescribirlas. status permite consultar el estado de la solicitud y del acuse. Para un prospecto, code debe entregarse por separado y únicamente en la conversación original verificada.
- La página /invitado/seleccion lleva la referencia opaca en el fragmento. El navegador la presenta por POST a /api/invitado/seleccion. La vista previa carece de acceso al detalle. Verificar el chat permite modificar cantidades y pedir el alta. La solicitud se registra en el borrador y queda disponible para consulta desde el ARM. Falta conectar esa consulta al circuito operativo de altas. Solo una vez verificados titular y habilitación por el circuito autorizado corresponde usar bind. El cliente debe ingresar con su cuenta. La vinculación no crea ni autoriza cuentas.
- La cuenta habilitada puede agregar códigos, combinar con la selección de invitado de esta pestaña, revisar, aceptar cambios y confirmar. La prueba de combinación permite descartar el resultado conservando el original. Una edición invalida la revisión previa. La versión del borrador se controla de nuevo dentro de la transacción del acuse. El precio del navegador nunca autoriza un cierre.
- Supuestos exclusivos del ensayo. Enlace de 24 horas, borrador de siete días desde la última edición, sesión específica de 30 minutos y código de cinco minutos con cinco intentos. La vigencia limita el acceso. Se debe definir la retención y depuración antes de cualquier uso real. renew emite otro enlace y anula el anterior sin perder el acuse. revoke interrumpe el acceso. Se conserva la evidencia del pedido aunque la URL caduque.

## Qué verificar en destino

Repetir los trece criterios de la 1.5.3 en réplica y resolver el tratamiento de varios registros de item_detalle por ítem. En la copia del ARM probar audio real interno, texto de corrección, el mismo PDF con el enlace y la verificación del titular. Probar móvil y computadora con cuentas de prueba distintas. Cotejar el alta, la sesión, el vendedor, los importes, las 20 líneas y un solo acuse en ERP y Mis pedidos. Confirmar vigencias y definición de permisos. Mantener separada la prueba de cobro, factura, reserva y pase a cartera.

Si falla una validación, detener la emisión de enlaces de ensayo y conservar los acuses hasta aclarar las confirmaciones inciertas. Para retirar el piloto, desactivar GUEST_WHATSAPP_V155 y, por separado, GUEST_CATALOG_V154 en la copia. Para volver al código anterior recuperar la rama de prueba anterior. No retirar la protección requireGuestLab. No usar esta compilación de prueba en producción.
