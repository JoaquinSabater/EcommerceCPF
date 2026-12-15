# Catálogo del ERP · Referencia para el carrito, el chatbot y el CRM

**Versión 1.0 · 15/12/2026 · Responsables técnicos · ERP y tienda**

Último cambio — Se documentaron la jerarquía del ERP, la descripción comercial y la identificación de variantes para el ensayo del carrito 1.4.0-rc.5.

## Regla de identificación

Cada variante tiene un **SKU**. Usá `articulos.codigo_interno` para consultar precio y stock, armar el pedido y vincularlo con el ERP. Conservá el código como texto. El nombre sirve para buscar y mostrar.

| Nivel | Relación en el ERP | Función |
|---|---|---|
| Categoría principal | `categorias_principales.id` | Rubro. 1 Accesorios, 2 Repuestos, 3 Otros (electrónica y equipos). |
| Subcategoría | `subcategorias.categoria_principal_id` → `categorias_principales.id` | Agrupa productos, por ejemplo Fundas o Vidrios. |
| Ítem | `items.subcategoria_id` → `subcategorias.id` | Diseño genérico. Acá se indican disponibilidad, venta de a diez y pertenencia al Club Sub Dólar. |
| Artículo | `articulos.item_id` → `items.id` y `articulos.marca_id` → `marcas.id` | Identifica la variante por marca y modelo, color o medida. Cada código tiene su propio precio y disponibilidad. |

Para la descripción comercial, uní en orden `items.nombre`, `marcas.nombre` y `articulos.modelo` con un espacio y quitá espacios sobrantes. Reservá rubro y subcategoría para clasificar. Por ejemplo, **Diseño 74 - Silky Samsung A03S** identifica la variante visible. Si otra marca comparte el diseño y el modelo, se conserva el código propio de cada una.

## Aplicación en los sistemas

- **Chatbot y CRM.** Buscá por cualquier combinación de diseño, marca y modelo. Si quedan varios códigos posibles, pedí el dato que permita distinguirlos. Conservá el SKU elegido y la cantidad en cada renglón. No traslades precio ni stock entre variantes.
- **Carrito.** Mostrá la misma descripción en catálogo, selección y revisión. Al confirmar, volvé a comprobar en el servidor la variante elegida, la cantidad, el precio y el stock. Si cambió la identificación, pedí revisar de nuevo. La selección por sí sola no reserva unidades.
- **Ficha web.** `item_detalle.item_id` enlaza con el ítem y aporta fotos, especificaciones y secciones de portada. MagSafe y Ofertas, por ejemplo, se definen mediante `categoria_magsafe` y `categoria_ofertas`. Un mismo diseño puede integrar varias secciones sin cambiar de rubro ni de SKU.

## Alcance del piloto y evidencia

La rc.5 limita el carrito invitado a Accesorios (1) y conserva las subcategorías como filtros. Las secciones de portada quedan fuera de este piloto. En la tienda, `src/app/api/productos-por-categoria/route.ts` permite verificar los indicadores de portada. La marca de «más vendidos» de la portada tampoco reemplaza el cálculo estadístico del chatbot.

El catálogo de ensayo consulta `articulos.precio_venta` en USD y calcula por código el stock físico menos el comprometido. Verificá en `src/lib/guestCatalog.ts` y `src/lib/guestOrder.ts` el cotejo con la lista aprobada, los múltiplos de venta y la revisión del pedido. El ERP admite artículos en pesos, que quedan fuera de este circuito. Las condiciones del piloto no se extienden a otros rubros.
