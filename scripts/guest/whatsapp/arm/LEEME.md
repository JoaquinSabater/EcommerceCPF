# ARM y carrito de WhatsApp 1.5.5 · Guía de integración en prueba

**Cellphonefree · 15/12/2026 · Responsable de negocio Dirección · Revisión técnica Sistemas**
Último cambio — Puente de ensayo para acompañar el PDF verificado del ARM 1.25.1 con un enlace de selección. La instalación en el servicio del ARM queda pendiente. Este código carece de transporte externo y no envía mensajes.

## Comprobar la entrega

Ejecutar `node --test scripts/guest/whatsapp/arm/bridge.test.cjs` desde la raíz de la copia de prueba. Los archivos `index.cjs` y `selecciones.json` pertenecen al simulador. Usan datos ficticios, con 20 variantes y dos revisiones de la misma selección. El primer detalle suma 81 unidades y USD 200. El segundo modifica PROTEC20 de 4 a 6 unidades y suma 83 unidades y USD 205. Los datos de ensayo de ambas revisiones se cotejaron línea por línea con sus PDF durante la preparación.

## Uso de bridge.cjs en una copia del ARM

1. Conservar la rama actual de atención y las decisiones de baja, pausa y derivación. Solo si se solicitó el carrito y se verificó el chat, llamar a `capture` antes de generar el documento. Pasar `cat` del paso de evaluación, `recipient` del mismo turno, `requested` y `verifiedChat` verdaderos. El servidor del ARM asigna `series` y `subject` opacos y persistentes, con 32 caracteres hexadecimales cada uno. Usar la misma serie al corregir, incrementar `revision` por cotización y conservarla en reintentos. Para un interesado sin alta, `accountId` queda nulo.
2. Continuar con el armado del PDF, la carga simulada y la segunda verificación de precio y stock. Conservar dentro de la misma ejecución la selección congelada, el archivo y la respuesta del cargador. Un mensaje de texto de retención o una selección incompleta no debe generar un enlace. Evitar cruzar archivos entre ejecuciones aunque coincidan los códigos y precios.
3. Llamar a `attach({origin,secret,snapshot,checked,transport})`. El campo `checked` contiene `cat`, `prepared` del generador de PDF y `outgoing` del preparador de salida. El transporte recibe la ruta de prueba y las opciones de una petición POST firmada. Debe usar exclusivamente el servidor de pruebas configurado, sin credenciales de navegador ni redirecciones, y devolver el JSON de éxito. La firma se calcula sobre los bytes exactos del cuerpo. Ante un error, conservar el borrador y no anunciar el envío. La salida modificada conserva el documento e incorpora «Revisar mi selección» en su texto. Probarla con un receptor simulado.
4. `command` genera el cuerpo de las operaciones de consulta, código, revocación, renovación y vinculación. `signed` arma la solicitud. El código se entrega por separado, únicamente al chat verificado. Obtener `generation` de `status` para `renew`. La asociación de una cuenta mediante `bind` requiere alta y titular comprobados. Nunca colocar códigos de verificación, firmas ni la identidad del destinatario en el enlace o en registros de prueba.
5. Para retirar el ensayo, detener el adaptador antes de deshabilitar la función en la tienda. Conservar el acceso de consulta de los pedidos inciertos y conciliar sus acuses antes de cualquier reintento. La emisión de una cotización no crea ni reserva un pedido.

La prueba de dictado comienza con una transcripción simulada sobre 20 opciones ya identificadas. Los conectores de voz, WhatsApp y ERP en servicio, la entrega física al destinatario y las credenciales de integración quedaron fuera del ensayo.
