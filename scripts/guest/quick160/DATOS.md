# Pedido rápido 1.6.0 · Datos para el ensayo

15/12/2026 · Responsable técnico del ensayo: equipo de tienda.
Último cambio — Datos opcionales de ventas y metas para la búsqueda de invitados.

## Habilitación y vuelta atrás

En la tienda de ensayo de 1.5.10 con búsqueda avanzada y diseños, activar
`GUEST_QUICK_V160=1` en servidor y `NEXT_PUBLIC_GUEST_QUICK_V160=1` al compilar.
La búsqueda sigue exigiendo base aislada sin red, lista vigente y coincidencia de
precio y múltiplo. No hay cambios en pedidos ni migraciones de datos operativos.
Para volver, desactivar las dos opciones y recompilar o restaurar 1.5.10.

El banco de prueba crea datos sintéticos automáticamente en una base desechable.
Desde la raíz, con los requisitos del ensayo integral instalados, ejecutar

```sh
node --test scripts/cart-guest-quick.test.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido
```

En una réplica independiente, el responsable del ERP debe exponer las dos vistas
de lectura que se detallan aquí y cotejar los resultados con la fuente de origen.
La [preparación del ensayo](../integral/rapido.cjs) muestra las columnas MySQL.
Los datos inventados de ese archivo sirven únicamente para probar la interfaz.

## Selección de productos

Cada diseño usa la misma clave opaca de subcategoría e ítem que el carrusel.
La cantidad sigue asociada al SKU. El stock descontado el comprometido debe
cubrir como mínimo un múltiplo de venta. El cierre vuelve a comprobar el pedido.

Al filtrar por subcategoría, se pueden ofrecer otros cinco modelos disponibles
para completar el surtido. Se omiten los equipos elegidos y los ya incluidos en
el ranking. Esta sugerencia también funciona sin ventas verificadas.

Para hasta cinco códigos agotados de la selección o buscados por código exacto,
se pueden ofrecer hasta tres opciones por código, sin sustitución automática. Se
exige marca, modelo, subcategoría y tipo coincidentes, con tipo identificado de
funda, cámara, pantalla o tableta. Si el artículo dejó de estar publicado, falta
de la lista o su identidad es incierta, se omite la sugerencia.

## Vista opcional de ventas

`carrito_invitado_ranking_arm` publica una única fila agregada por SKU y período.
El adaptador de la réplica calcula los datos y los controles del origen. No debe
contener identificadores de compradores, operaciones individuales ni información
de cuentas.

| Campo | Tipo | Contrato |
| --- | --- | --- |
| sku | VARCHAR(30) | Código vigente con su identidad cotejada en origen |
| desde, hasta | DATE | Límites inclusivos de los últimos 14 días completos en Buenos Aires, hasta ayer |
| unidades | INT | Cantidad neta de devoluciones |
| centavos | BIGINT | Importe mayorista neto en centavos USD, descontando bonificaciones y créditos una sola vez |
| continuidad | TINYINT | 1 si hubo ventas netas positivas la última semana y en alguna de las tres anteriores |
| dispersion | TINYINT, opcional en 1.6.5 | Campo histórico sin uso en la tienda. El cero de origen puede indicar dato sin medir |
| cobertura | TINYINT | 1 si hubo disponibilidad física los 14 días, 0 si fue parcial o desconocida |
| verificado | TINYINT | 1 si el origen validó la publicación, los códigos, la identidad y el período completo |

Solo cuentan filas verificadas con continuidad y ambas métricas positivas. El
servidor elige tres modelos por unidades y otros dos por facturación, desempata
por la otra métrica y código, y evita repetir marca y modelo. Desde 1.6.5 sólo
se avisa sobre cobertura parcial. La [concentración](../concentration165/LEEME.md)
se mide exclusivamente dentro del ERP. El comprador recibe
los productos, el período y los avisos, sin cifras de ventas. Si la vista no
está disponible, el período no coincide o hay códigos duplicados, se omite el
ranking. Verificar en réplica el resultado para un mismo corte, familia y lista.

## Vista opcional de beneficios

`carrito_invitado_beneficios_arm` solo admite metas generales para cualquier
invitado, autorizadas y expresadas en centavos USD sobre el total de mercadería.
No cargar condiciones por cliente, familia, medio de pago o segmento.

| Campo | Tipo | Contrato |
| --- | --- | --- |
| etiqueta | VARCHAR(80) | Texto público, breve y único |
| metaCentavos | INT | Umbral positivo |
| desde, hasta | BIGINT | Vigencia en milisegundos Unix, desde inclusive y hasta exclusivo |
| aprobado | TINYINT | 1 únicamente para metas autorizadas |

Cada meta pública incluye su vencimiento `until` en milisegundos Unix.
Hasta 16 metas simultáneas. Sin vista, con vigencia inválida o con precios
ocultos no se muestran metas. El mínimo de primera compra sigue la configuración
del servidor de revisión. La barra informa lo que falta y no cambia ningún
precio ni otorga descuentos, crédito o condiciones.
