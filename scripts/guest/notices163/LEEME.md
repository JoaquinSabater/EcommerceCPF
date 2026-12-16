# Carrito de invitados 1.6.3 · Avisos y seguimiento

**15/12/2026 · Sistemas · Base común 1.6.1 (700c58d) · Solo para réplica**

Último cambio — Avisos de primera compra desde el servidor y acceso del titular a su pedido. El ensayo simula los envíos. No se instala un servicio de mensajería ni una tarea programada.

## Preparación

Usar una copia nueva y aislada de la [1.6.1](../quick161/LEEME.md) con los controles de alta de Ventas y Administración. Sin dependencias nuevas. Después de instalar el esquema de alta, aplicar [avisos.sql](avisos.sql) y seguir la [guía de activación](../access163/LEEME.md). El banco temporal instala ambos esquemas desde arm158/instalar.cjs. La instalación manual de la barrera de alta por sí sola no los crea.

Habilitar GUEST_NOTICES_V163=1 y NEXT_PUBLIC_GUEST_NOTICES_V163=1 al compilar y ejecutar en el laboratorio. Configurar el origen y la clave de ensayo según la guía de activación. Mantener MySQL sin red y con el programador desactivado.

## Qué comprobar en el ERP

1. Invocar `enqueueNotice(cx, order, event)` dentro de la transacción que cambia el pedido, antes de confirmarla. La recepción usa `receipt`. El simulador del ERP muestra los puntos de integración de `approval` tras las dos firmas, `conversion` para cada tanda y `shipment` al despachar. Si la operación se revierte, tampoco se guarda el aviso.
2. Diferenciar cuenta habilitada con pedido retenido, registro parcial y registro completo. Despacho requiere que todos los pedidos tengan remito despachado del mismo cliente. La consulta y los avisos funcionan con el navegador cerrado. No tratar una aprobación de cuenta como comprobante de compra.
3. Procesar una fila pendiente de arm_avisos mediante `dispatchNotice(pool, id, adapter)` fuera de la transacción comercial. Se vuelve a verificar el titular, el contacto y el último estado. Omitir avisos superados. El adaptador comprueba el permiso de canal y plantilla con `allowed`, prepara el acceso con `issueAccess` y simula la entrega con `send`. Usar correo y, solo para el ingreso autorizado por WhatsApp, también ese canal. El enlace de activación viaja únicamente en el primer correo de habilitación.
4. Conservar la referencia única por entrega. Una aceptación acredita recepción por el proveedor. Solo el rechazo inequívoco admite reintentos hasta tres intentos totales. Conciliar manualmente resultados inciertos, entregas interrumpidas en estado sending y casos en review antes de repetir.

## Pruebas

~~~sh
python3 scripts/guest/mysql/aislado.py scripts/guest/notices163/pruebas.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --avisos
~~~

Ensayar 20 códigos y 83 unidades por USD 205, registro directo, retención, 12 + 8, doble intento, despacho y consulta desde otro dispositivo. Repetir con canal no autorizado y respuesta incierta. Para la prueba conjunta con 1.6.2 integrar las dos ramas en una tercera copia, preparar también las tablas de demanda y sumar --stock al segundo comando.

## Pendientes y recuperación

Sistemas debe validar la correspondencia de estados, altas, remitos y contactos del ERP en réplica. Faltan la integración del emisor con los canales autorizados de prueba y la verificación de entrega y acceso de punta a punta antes de considerar una habilitación. No conectar destinatarios reales. Para volver atrás detener el emisor de ensayo, desactivar ambas opciones y recompilar o usar 700c58d en una copia separada. Conservar y conciliar los registros y las cuentas.
