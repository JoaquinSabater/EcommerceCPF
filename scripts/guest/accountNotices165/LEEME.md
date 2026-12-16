# Avisos del pedido de una cuenta existente · 1.6.6

**16/12/2026 · Sistemas · Validación en réplica**

Último cambio — Si el ERP mantiene al ARM en una recompra habilitada, el aviso interno llega al responsable de Ventas por función. El pedido conserva el vendedor técnico. El aviso no asigna cartera, comisiones ni ventas a ninguna persona. Si la cuenta tiene vendedor humano, el aviso interno sigue destinado a ese vendedor. En ambos casos el titular recibe un aviso de recepción. El alta del invitado conserva el circuito de la 1.6.3.

Usar una réplica nueva y aislada según la [guía de acceso](../account165/LEEME.md). Instalar primero [acuses.sql](../recompra166/acuses.sql) y luego [avisos.sql](avisos.sql). La cola 1.6.5 requiere una migración aparte si tiene avisos pendientes. Conservarla para conciliación. El comprobante del pedido y los dos avisos se graban en la misma transacción. Si la tabla falta, la transacción se revierte. Se admite como máximo un aviso al cliente y uno interno por pedido, incluso si cambia el rol. Un reintento del mismo cierre recupera el acuse original.

El adaptador de ensayo invoca `dispatchAccountNotice` con la conexión de la réplica, el identificador de aviso pendiente y un receptor simulado. La función comprueba de nuevo la cuenta, su habilitación y el vendedor antes de entregar. Para el ARM exige que la recompra esté verificada y que el vendedor técnico siga activo y correctamente identificado, con independencia del indicador de informes. El mensaje de recepción no supone la aprobación del pedido, una reserva, un cobro ni una fecha de salida.

- El adaptador debe buscar en el ERP el contacto verificado, el canal admitido y el permiso de entrega. No usar los datos del formulario del invitado. Para la prueba simular la aceptación sin recurrir a servicios de mensajería.
- Los roles `cliente` y `vendedor` incluyen su identificador. Para `ventas`, `recipientId` es `null`. El conector debe resolver el responsable autorizado de Ventas. Si no lo puede confirmar, devolver `no_channel`. Nunca usar como contacto el ID del ARM ni derivar el aviso a un vendedor por defecto.
- Usar la referencia `deliveryId` como clave única al integrar con la mensajería existente. Verificar antes si el ERP ya emite un aviso equivalente. No habilitar dos emisores.
- `pending` espera entrega. `sending` indica un intento tomado. `sent` acredita aceptación por el adaptador, sin confirmar lectura. `skipped` indica falta de canal autorizado. `review` exige revisar identidad o entrega incierta. Si el proceso se interrumpe en `sending`, conciliar por referencia antes de cualquier reintento.
- No se programa ningún proceso ni se activa un envío real. Para retirar la función, desactivar las opciones de cuenta y conservar la cola para conciliación.

El [ensayo](pruebas.cjs) cubre reversión si la cola falla, cinco cierres simultáneos por tipo de cuenta, recuperación del acuse sin duplicar avisos, entrega concurrente en memoria, cambio de vendedor, cambio del indicador de informes, desactivación del ARM y entrega incierta.
