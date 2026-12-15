# Carrito mayorista 1.6.0 · Pedido rápido

**15/12/2026 · Sistemas · Rama de pruebas · Base 1.5.10 (cc93cd8)**

Último cambio — Dos vistas del catálogo sobre un solo carrito, cantidades desde cero, fotos por diseño, importes por variante, sugerencias de compra y búsqueda dentro de la selección verificada de WhatsApp.

Esta rama incluye [1.5.10 y su circuito de alta](../arm1510/LEEME.md), con la conversión parcial de 1.5.9 y la revisión de las dos áreas. Usar esta rama sola en una copia de ensayo. Sin dependencias nuevas, migraciones de pedidos, cambios en la lista ni descuentos nuevos.

## Reproducir

Seguir los requisitos de [1.5.10](../arm1510/LEEME.md) en una copia limpia, sin archivos de entorno, credenciales ni conexiones externas. Instalar las dependencias del proyecto usando el bloqueo de pnpm. El banco requiere Node 24, Python 3.9 o posterior, OpenSSL, Chrome, Playwright y MySQL 8.4 con socket local. Definir MYSQL_TEST_HOME y, si es necesario, CHROME_TEST_PATH. Desde la raíz ejecutar

~~~sh
node --test scripts/cart-guest-quick.test.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido
~~~

El segundo comando habilita las dos opciones de pedido rápido en el laboratorio. Genera una tienda local, datos sintéticos, dos diseños y una selección por WhatsApp simulada. Las capturas quedan en scripts/guest/whatsapp. Omitir --rapido para comprobar el circuito anterior con la función apagada. Ejecutar también el conjunto de pruebas ERP de la versión anterior. Nunca instalar el banco de pruebas en la base operativa.

## Validación en una réplica

1. Conservar los ajustes previos de búsqueda, catálogo, fotos, diseños y alta. Configurar GUEST_QUICK_V160=1 en servidor y NEXT_PUBLIC_GUEST_QUICK_V160=1 al compilar. Validar las [fuentes de solo lectura](DATOS.md) con el responsable del ERP. Si faltan datos confiables, omitir la información que depende de ellos. Cotejar importes con la publicación vigente.
2. En la tienda de invitados alternar Ver productos y Pedido rápido. Probar un diseño, buscar por modelo y código, abrir la foto de una variante y escribir cantidades sin tocar Agregar. Enter pasa al campo siguiente. Cero quita la línea. Verificar el máximo, los múltiplos y el aviso de una entrada inválida antes de continuar.
3. Elegir una familia para consultar sugerencias. Comparar los cinco modelos con el mismo corte de 14 días completos y los controles del origen. Buscar un código agotado y confirmar coincidencia de marca, modelo, familia y tipo. Ninguna opción sustituye la línea original. Con precios ocultos no se muestran importes. Validar una meta vigente y retirar los ejemplos de ensayo.
4. Repetir la selección sintética en ambas vistas. Los 20 códigos deben sumar 83 unidades y USD 205, sin diferencias al cambiar de vista, filtrar, abrir el carrito y recargar la pestaña. En 320, 360, 390 y 1280 px comprobar el ancho de las filas y el total. Registrar tiempo y errores en teléfono con personas, alternando el orden de las vistas. El recuento de acciones del navegador excluye la navegación y el desplazamiento.
5. El enlace de WhatsApp exige la verificación anterior. Buscar un código dentro de sus líneas debe conservar el resumen de todo el pedido. La selección del enlace permanece separada del catálogo y respeta las reglas de combinación y permisos anteriores.
6. Repetir alta, doble aprobación, diferencias de precio, stock, reintento y recuperación. Con diferencia, comprobar retención y luego procesar 12 códigos (49 unidades, USD 120) y 8 (34 unidades, USD 85) en dos tandas con un solo acuse. Sin diferencias, verificar un único solicitado por las 83 unidades. Comprobar en la réplica el stock por código, las exclusiones del vendedor técnico, comisiones e informes.

## Recuperación

Desactivar ambas opciones y recompilar, o volver a cc93cd8 en una copia separada. Conservar y conciliar los pedidos en curso y sus acuses antes de repetir operaciones. La versión comparte el formato del carrito anterior. No hay que borrar carritos, tablas ni pedidos. La entrega es para validación y no autoriza un despliegue.
