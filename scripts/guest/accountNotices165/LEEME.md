# Avisos del pedido de una cuenta existente · 1.6.5

**16/12/2026 · Sistemas · Validación en réplica**

Último cambio — Cada preliminar confirmado por una cuenta habilitada deja un aviso de recepción para su titular y uno para su vendedor humano. La compra como invitado nuevo conserva el circuito de avisos de la 1.6.3.

Instalar [avisos.sql](avisos.sql) una vez en la réplica según la [guía de acceso](../account165/LEEME.md). El comprobante del pedido y las dos filas iniciales se graban en la misma transacción. Si la tabla falta, la transacción se revierte. La restricción por pedido y destinatario evita duplicar los avisos. Un reintento del mismo cierre recupera el acuse ya emitido.

El adaptador de ensayo invoca `dispatchAccountNotice` con la conexión de la réplica, el identificador de aviso pendiente y un receptor simulado. La función comprueba de nuevo la cuenta y el vendedor antes de entregar. El mensaje de recepción no supone la aprobación del pedido, una reserva, un cobro ni una fecha de salida.

- El adaptador debe buscar en el ERP el contacto verificado, el canal admitido y el permiso de entrega. No usar los datos del formulario del invitado. Para la prueba simular la aceptación sin recurrir a servicios de mensajería.
- Usar la referencia `deliveryId` como clave única al integrar con la mensajería existente. Verificar antes si el ERP ya emite un aviso equivalente. No habilitar dos emisores.
- `pending` espera entrega. `sending` indica un intento tomado. `sent` acredita aceptación por el adaptador, sin confirmar lectura. `skipped` indica falta de canal autorizado. `review` exige revisar identidad o entrega incierta. Si el proceso se interrumpe en `sending`, conciliar por referencia antes de cualquier reintento.
- No se programa ningún proceso ni se activa un envío real. Para retirar la función, desactivar las opciones de cuenta y conservar la cola para conciliación.

El [ensayo](pruebas.cjs) cubre reversión si la cola falla, cinco cierres simultáneos, reintento, entrega en memoria por destinatario, cambio de vendedor y entrega incierta.
