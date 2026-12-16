# Carrito 1.6.6 · Conciliación de recompras con el ERP

**16/12/2026 · Sistemas · Validación técnica en réplica**
Último cambio — Prueba local de dos operaciones de la misma cuenta, con vendedor humano o técnico ARM, por web y por WhatsApp.

## Alcance

El verificador trabaja fuera del carrito y del servidor. Compara observaciones de laboratorio posteriores a un cierre exitoso. Los nombres de los campos sirven solo para ordenar las pruebas. El formato de transporte y la compatibilidad del acceso por cuenta quedan pendientes de contrastar con el conector de Sistema. Esta carpeta carece de llamadas HTTP, SQL, trabajos programados y envíos. Su retiro no afecta al servicio.

Desde la raíz de la rama, con Node 24, ejecutar

~~~sh
node --test scripts/guest/contrato166/conciliar.test.cjs
~~~

Los casos usan dos recompras por cuenta, 20 códigos, 83 unidades y USD 205 por operación. Hay ejemplos de pérdida de respuesta, reintento, consulta de estado y diferencias de identidad, detalle, destinatario y atribución. El resultado solo acredita el comportamiento del verificador con datos ficticios.

## Cómo usarlo en la réplica

El responsable de la réplica puede llamar a `conciliar(casos)` desde una prueba aislada, con una entrada por operación. Ver el ejemplo `caso()` en [las pruebas](conciliar.test.cjs). Para evitar validar una respuesta contra sí misma, tomar cuatro fuentes independientes.

| Fuente | Qué cotejar |
|---|---|
| `esperado` | Cuenta de ensayo, vendedor original y condición de técnico, canal, referencia única del intento y selección aceptada por código, cantidad y centavos USD. Dos compras idénticas pueden ser operaciones distintas. |
| `revision` | Resultado traducido a los campos de la tienda. Se contrastan unidades de venta, precios, subtotales, total, mínimo y habilitación para confirmar. |
| `respuestas` | Identificador de preliminar y resultado del primer cierre, reintento o recuperación. Conservar un solo primer resultado si se recibió. Si se perdió, empezar con el reintento o la recuperación. Una respuesta incierta requiere consulta y conciliación con la misma referencia. |
| `evidencia` | Registros de la réplica, medidos antes y después. Un preliminar, detalle exacto, acuse de recompra completo y dos intenciones de aviso entre todos los emisores. Cotejar cuenta, vendedor, ausencia de alta, captación y definitivos de tienda. En ARM, sin comisiones ni atribución a vendedores humanos. En WhatsApp, fuera de la bandeja de prospectos. |

Los indicadores de controles y coincidencias se calculan a partir de evidencia del cierre original y del registro persistido. Un dato sin verificar debe quedar ausente y hacer fallar la prueba. No completar con valores favorables por defecto. Comprobar que cada destinatario sea el autorizado por el ERP. En una recompra ARM, el segundo aviso corresponde al responsable de Ventas y la cuenta conserva el vendedor técnico. La prueba verifica las intenciones de aviso, no su entrega.

## Pendiente con Sistema

- Estructura actualizada y saneada de los objetos necesarios, con tipos, claves, restricciones, vistas y disparadores. Confirmar cómo se distingue un acuse de alta único e inmutable de los acuses por recompra.
- Conector de ensayo y ejemplos sintéticos de estado, revisión, cierre, discrepancia y respuesta perdida. Confirmar cómo se validan la sesión, el vínculo de WhatsApp y el CUIT contra CRM, y qué referencia conserva el ERP en cada reintento. Mantener credenciales y datos reales fuera de estos archivos.
- Validar en réplica el alta con doble aprobación por separado. En recompra, variar precio, stock y condiciones entre revisión y cierre. Ante una diferencia verificar que no se cree un preliminar ni se emitan avisos. Repetir un cierre válido cinco veces en paralelo, recuperar el acuse y realizar después otra compra con una referencia diferente. Identificar el único emisor de cada aviso y el destinatario de Ventas. Mantener los definitivos en el ERP.
