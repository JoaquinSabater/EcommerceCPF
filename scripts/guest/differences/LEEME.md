# Carrito 1.5.4 · Revisión de diferencias y rendimiento

**Cellphonefree · 15/12/2026 · Responsable de negocio Dirección · Revisión técnica Sistemas**
Último cambio — Los borradores vinculados pueden conocer todas sus diferencias antes de solicitar la revisión comercial. El buscador de invitados puede reutilizar la edición del catálogo.

## Cómo probarlo localmente

Usar Node 24 con las dependencias de la tienda en una copia aislada. Desde la raíz del proyecto ejecutar las pruebas y luego la comparación.

~~~sh
node --test scripts/guest/differences/pruebas.cjs
node scripts/guest/differences/carga.cjs
~~~

El simulador trabaja con datos ficticios en memoria. El primer comando comprueba pedidos de 20 códigos, cambios de precio y disponibilidad, lotes, alta de variantes, permisos, caducidad e invalidación. También comprueba la separación de consultas simultáneas y de la visibilidad de precios. La prueba de 250 líneas corresponde al límite del carrito web. La propuesta por WhatsApp sigue limitada a 20 códigos.

El segundo comando compara cuatro corridas con el índice desactivado, activado, activado y desactivado, respectivamente. Cada corrida calienta el buscador, procesa 100 consultas en grupos de hasta ocho sobre 1.617 variantes y coteja los resultados por huella. Las mediciones incluyen el tiempo en Node bajo esa carga. Quedan fuera los costes reales de MySQL, la red y el navegador. Volver a medir en la réplica con volumen y dispositivos representativos.

## Alcance y recuperación

- **Visitante con cuenta.** Con búsqueda paginada e índice activo, al revisar se comparan los precios visibles en pantalla con la validación del servidor. Los importes previos se envían solo como referencia de comparación. Si hay diferencias, se mantiene la selección, se actualiza el catálogo y se marcan los códigos afectados antes de una nueva revisión. Ninguna cifra enviada por el cliente se utiliza para firmar el total. La recuperación de un acuse anterior tiene prioridad. El circuito sin referencia de precios mantiene la revisión habitual.
- **Diferencias.** guestDifferences realiza la comprobación previa que usa el servicio de selección 1.5.5. Se requiere cuenta habilitada. Devuelve las incidencias por código, en el orden del borrador, sin divulgar cantidades internas. Una variante puede tener varias incidencias. Ante precios no conciliados con la lista, variantes restringidas o datos ambiguos se indica que la línea no está disponible. El comprador decide cada cambio y acepta la revisión vigente antes de confirmar. El cierre mantiene sus propios controles.
- **Búsqueda.** En el entorno aislado con búsqueda paginada, activar GUEST_CATALOG_V154=1 en el servidor y reiniciarlo. Cada consulta vuelve a leer los metadatos públicos, comprueba la huella y vigencia de la lista y, si están habilitadas, las fichas y sus fotos. Solo reutiliza la proyección y clasificación de la edición coincidente. Nunca conserva existencias, selecciones o búsquedas del usuario entre solicitudes.
- **Recuperación.** Desactivar GUEST_CATALOG_V154 y reiniciar la copia para omitir el índice reutilizable. El circuito de selección de WhatsApp se controla por separado. Las herramientas de prueba no autorizan el despliegue.
