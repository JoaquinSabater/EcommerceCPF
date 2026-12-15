# Carrito 1.5.7 · Control de atribución comercial

**Cellphonefree · 15/12/2026 · Responsable del ensayo Sistemas · Validación funcional Ventas y Administración**

Último cambio — Cotejo por operación, imputación y vendedor de dos exportaciones sintéticas del mismo escenario. La verificación funciona localmente con Node 24. Carece de conexión a servicios y de reglas de liquidación.

## Ejecución

Desde la raíz de la copia, ejecutar los controles y consultar el formato.

~~~sh
node --test scripts/guest/arm157/contraste.test.cjs
node scripts/guest/arm157/contraste.cjs --ejemplo
node scripts/guest/arm157/contraste.cjs control.json candidato.json
~~~

1. Preparar el resultado esperado de manera independiente, antes de activar el cambio en el ensayo. Conservar los antecedentes humanos sin cambios y agregar los hechos digitales y pendientes previstos en el guion. El control debe representar el mismo corte final que el candidato.
2. Reproducir el guion en una réplica aislada. Obtener los datos del mismo corte, incluyendo las salidas reales de cada informe de prueba. Mantener las filas de la identidad técnica que aparezcan indebidamente en informes de personas. Si se filtran antes del contraste se oculta el error. Usar únicamente archivos JSON locales con datos ficticios, menores o iguales a 1 MB por archivo. No subir exportaciones al repositorio.
3. Comparar ambos archivos. Código de salida 0 indica igualdad. Código 1 indica diferencias entre controles consistentes, con las claves afectadas. Código 2 indica datos incompletos, inconsistentes o incompatibles con el escenario. Ante 1 o 2 detener la prueba y revisar los documentos de origen. La función `contrastar(antes,despues)` devuelve `coincide`, `diferencias` y recuentos o lanza un error si una muestra falla.

## Contrato del escenario

Usar como referencia el JSON completo de `--ejemplo`. Los identificadores son ficticios, estables y de una letra mayúscula seguida de 1 a 8 dígitos. No regenerarlos por posición. Las cantidades monetarias usan enteros en centavos y una misma unidad de ensayo. Los importes de control para comisiones son arbitrarios, ya calculados, sin interpretación económica.

| Campo | Criterio |
|---|---|
| `version`, `sintetico`, `corte`, `tecnico` | Versión de formato 1, marca verdadera, corte y código técnico idénticos en ambos archivos. |
| `recuento` | Cantidades independientes de registros en origen por conjunto, anteriores a la exportación. Todas las fuentes deben tener filas. |
| `operaciones` | Un registro por pedido. `canal` identifica la atribución histórica humana, digital o pendiente del pedido. `vendedor` identifica sólo a la persona a quien se atribuye la operación. Para digital y pendiente se informa `null`. La referencia técnica del ERP se identifica por separado en cabecera. |
| `pases` y `cartera` | Un pase aceptado por cuenta ensayada y una fila por cuenta de cartera humana al corte. La secuencia `orden` es positiva y única entre pedidos, pases y movimientos. La primera compra debe estar íntegramente cobrada antes del pase. |
| `movimientos` | Una fila por despacho, devolución o aplicación de cobro. Conservar la operación de origen y la atribución observada en el informe de movimientos. Cada importe es positivo. El neto resta las devoluciones. |
| `pagos` | Una cabecera por cobro sintético. Cada imputación refiere su cabecera mediante `pago`. Otros movimientos llevan `null`. La suma de las aplicaciones debe igualar la cabecera, que se usa sólo para cotejo. |
| `comisiones` | Una línea estable por operación humana, concepto y beneficiario del escenario. Se compara el importe de cada línea y el acumulado individual. Los conceptos de operaciones asistidas o en disputa requieren revisión aparte. |
| `indicadores` y `ranking` | Una fila por persona en cada salida. Comparar cupo comercial, variable, puesto y estadísticas. El ensayo requiere al menos dos vendedores. |
| `totales` | Cuatro filas independientes de control en el objeto, `empresa`, `humano`, `digital` y `pendiente`. Para cada indicador el total general debe coincidir con la suma de los tres grupos. |

## Resultado de referencia en unidades de ensayo

| Grupo | Pedidos | Importe | Despachado | Devuelto | Neto despachado | Cobrado |
|---|---:|---:|---:|---:|---:|---:|
| Humano | 2 | 550 | 550 | 0 | 550 | 550 |
| Digital | 1 | 205 | 205 | 10 | 195 | 205 |
| Pendiente de atribución | 1 | 110 | 110 | 0 | 110 | 0 |
| Empresa | 4 | 865 | 865 | 10 | 855 | 755 |

El pedido digital se despacha en dos etapas, 120 antes del pase y 85 después. La devolución de 10 conserva el origen. El receptor tiene una operación propia posterior de 250. Para el ensayo en réplica usar el corte E1, con tres cobros independientes. Cada recibo corresponde a una sola cuenta.

La opción adicional `--ejemplo-lote` reserva el corte L1 para una prueba aritmética aislada que agrupa comprobantes independientes por 300 y 205 en un lote de 505. No cargar ese lote como recibo ni imputar fondos entre cuentas.

El contraste detecta redistribuciones aunque el total coincida y el orden de las filas varíe. Dos copias de la misma exportación o dos informes con un mismo error de origen no constituyen una verificación independiente. El resultado requiere revisión funcional de los responsables antes de cualquier habilitación.
