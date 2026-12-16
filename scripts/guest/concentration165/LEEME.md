# Concentración de compradores por SKU · Piloto 1.6.5

**16/12/2026 · Criterio de negocio para revisar con Dirección · Validación en réplica por Sistemas**

Último cambio — Se eliminan del carrito las dos advertencias de concentración y el desempate por dispersión. Se agrega una consulta interna de referencia para validar el criterio en MySQL 8 con datos sintéticos.

## Qué cambia en el carrito

La tienda deja de consultar `dispersion`. El cero histórico puede significar que el ERP aún no lo midió. El orden funciona igual si la columna contiene cero, uno, nulo o no existe. Se conservan los controles de verificación, continuidad, cobertura y disponibilidad, el ciclo de tres referencias por unidades y dos por facturación neta y los desempates por la otra métrica y el código. Las dos pantallas ignoran la alerta aun con respuestas viejas. El servidor devuelve `caution: false` para las interfaces anteriores.

La medición siguiente queda dentro del ERP. No modifica el ranking, los precios ni las recomendaciones al cliente. La corrección pública se puede ensayar sin habilitar la medición.

## Regla piloto

1. Tomar un SKU y los catorce días completos previos a la fecha de consulta en Buenos Aires. Para el 16/12/2026 corresponden el 02/12 al 15/12 inclusive. Usar la misma población de ventas efectivas y el mismo corte que en el ranking del ARM. Excluir pedidos preliminares, operaciones de prueba, anulaciones y duplicaciones entre pedidos y remitos.
2. Agrupar por comprador único del ERP. Consolidar las fichas de un mismo titular según la correspondencia validada en origen. Un comprador con varias compras cuenta una vez. Restar devoluciones, bonificaciones y créditos una sola vez según su imputación en el ranking. Quien devuelve todo y queda con ambas métricas en cero deja de contar.
3. Conciliar contra los totales verificados de unidades netas y facturación neta en centavos de USD del SKU. Exigir datos completos, **al menos cinco compradores y veinte unidades netas**. Si falla la calidad o la muestra, marcar `NO_MEDIDO` y dejar los porcentajes en nulo. Mantener diferenciados los motivos.
4. Para cada métrica por separado, ordenar los compradores de mayor a menor. Dividir la contribución del primero y la suma de los tres primeros por el total del SKU en esa métrica. Los líderes por unidades y por facturación pueden ser distintos.
5. Clasificar como `CONCENTRADO` si el primero alcanza el **50 %** o si los tres primeros suman el **80 %**, en cualquiera de las dos métricas. Registrar cuál activó la señal. En los demás casos medidos, usar `DISTRIBUIDO`. La decisión usa valores exactos antes de redondear los porcentajes para presentación.

| Unidades netas por comprador | Resultado de unidades |
| --- | --- |
| 4, 4, 4, 4, 4 | 20 % y 60 %. No activa la señal. Verificar también facturación. |
| 6, 5, 5, 2, 2 | 30 % y 80 %. Activa la señal por los tres mayores. |
| 10, 3, 2, 2, 2, 1 | 50 % y 75 %. Activa la señal por el mayor. |
| 5, 5, 5, 5 | Cuatro compradores. Muestra insuficiente. |

Los límites son una hipótesis para probar. Con pocos compradores el peso de los tres primeros tiende a ser alto. Antes de usarlos para decisiones comerciales, cotejar varios períodos de 14 días por familia y tamaño de muestra. Revisar especialmente si un solo pedido mayorista explica el resultado y si los artículos vuelven a venderse a distintos compradores en el corte siguiente. En artículos con quiebres de stock, considerar por separado la disponibilidad.

## Cómo comprobarlo en réplica

[medir.sql](medir.sql) contiene una única consulta de lectura. No crea vistas ni modifica el ERP. Recibe un parámetro `?` de fecha local, por ejemplo `2026-12-16`. [pruebas.cjs](pruebas.cjs) construye dos fuentes de ensayo en un motor temporal.

- `carrito_invitado_ranking_arm` corresponde al [agregado del ranking](../quick160/DATOS.md). Se espera una fila verificada por SKU y corte. La consulta sólo devuelve SKU publicados para ese período. Una fila ausente equivale a falta de medición.
- `erp_movimientos_arm_ensayo` es un contrato de ejemplo. Sistemas debe mapearlo a los movimientos efectivos de la réplica. No se supone que exista esa tabla en el ERP. Cada fila contiene el SKU, una clave única de renglón `movimiento`, la clave consolidada `comprador`, `fecha_art` de imputación local, `tipo`, `unidades`, `centavos` y `verificado`. Ambas claves son enteros positivos internos y no salen en el resultado.
- Usar `VENTA` con ambas métricas positivas, `AJUSTE` con signo negativo en al menos una de ellas y cero o negativo en la otra, y `ANULADA` para excluir un renglón anulado. No duplicar ajustes ya incluidos en el neto. Dejar `verificado` en 1 sólo cuando la identidad, el origen y la imputación estén conciliados. Una identidad ambigua, duplicado, saldo negativo, discrepancia entre fuentes o neto positivo en una sola métrica impide medir el SKU.
- Cotejar los cuatro porcentajes y el motivo con el detalle agrupado de la réplica. Mantener las claves, cuentas e información de compradores dentro del ERP. Comunicar únicamente resultados agregados de ensayo.

Para reproducir desde la raíz de la copia, con `MYSQL_TEST_HOME` apuntando al MySQL de laboratorio y las dependencias de la tienda instaladas, ejecutar

~~~sh
node --test scripts/cart-guest-quick.test.cjs scripts/cart-guest-ranking164.test.cjs scripts/cart-guest-browser164.test.cjs scripts/cart-guest-concentration165.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/concentration165/pruebas.cjs
~~~

El ensayo SQL cubre 19 SKU ficticios, ambos límites exactos, la diferencia entre métricas, el corte de fechas, devoluciones, bonificaciones, anulaciones, compradores repetidos, muestras insuficientes y errores de calidad. También comprueba la lectura de ventas sin columna de dispersión. Para retirar el piloto basta con dejar de ejecutar la consulta. Conservar en la tienda la corrección de avisos.
