# Publicación de precios para el carrito de ensayo

**1.4.0-rc.5 · 15/12/2026 · Prueba a cargo del equipo de ERP · Último cambio — Se mantiene la importación manual de ARM en MySQL aislado. Cada variante debe coincidir por código, precio y presentación.**

El carrito lee el precio y el stock vendible del ERP. Solo ofrece una referencia si el precio en centavos y la presentación coinciden con la lista aprobada. El importador coloca el último control de ARM en `carrito_invitado_publicacion`. La tienda lo lee a través de `carrito_invitado_lista_arm`. La tabla de n8n queda fuera de MySQL.

## Prueba con datos ficticios

Desde la raíz del ecommerce, luego de preparar la copia aislada con `instalar.cjs`, configurá el entorno del proceso. Usá una cuenta local de ensayo distinta de `root`, con lectura y actualización de la tabla de publicación. La conexión es por socket local, a la base `cpf_carrito_ensayo` con red desactivada. No uses la conexión de la tienda.

| Variable | Valor en el ensayo |
|---|---|
| `GUEST_TEST_SOCKET` | Ruta absoluta del socket MySQL de la instancia descartable |
| `GUEST_TEST_USER` | Cuenta local del importador |
| `GUEST_TEST_PASSWORD` | Opcional. Inyectar externamente la credencial de prueba, sin guardarla en archivos o comandos |
| `GUEST_LIST_FILE_ID` | Para la prueba sintética, `lista-sintetica`. Debe coincidir en la tienda y el importador |

La prueba unitaria funciona sin base de datos. El segundo comando genera diez referencias ficticias e importa la publicación sin escribir archivos. Los artículos que carezcan de correspondencia en el ERP de ensayo quedarán fuera del catálogo.

```sh
node --test scripts/guest/erp/lista.test.cjs
node -e 'process.stdout.write(JSON.stringify(require("./scripts/guest/erp/lista.test.cjs").ficha()))' | node scripts/guest/erp/lista.cjs
```

## Ensayo con el formato de ARM

En otra copia limpia, usá el identificador oficial provisto por Dirección en ambos procesos y la exportación autorizada de una única fila de la lista de ensayo. Mantené ambos fuera del repositorio. El canal de entrada debe estar bajo control de Tecnología. El cotejo SHA-256 verifica integridad de las filas, pero no autentica al emisor. La aprobación y la comprobación del archivo siguen a cargo del sincronizador de ARM.

```sh
node scripts/guest/erp/lista.cjs < "$PUBLICACION_ARM"
```

`PUBLICACION_ARM` apunta a un archivo local UTF-8 del ensayo. Se admite una fila JSON, un objeto de n8n con `json`, un arreglo de un elemento o CSV con comas, comillas dobles y una única fila de datos. El CSV espera la siguiente cabecera, opcionalmente seguida de `vence` y/o `venceEn`.

```text
archivo,estado,version,fecha,etag,mod,sha256,shaFilas,filasJson,comprobada,cantidad,control,motivo
```

La fila activa debe tener versión 11.0 o posterior y las diez familias del contrato ARM. Cada artículo incluye `articulo`, `centavos`, `familia`, `marca`, `minimo`, `modelo` y `sku`. Deben conservarse el texto exacto de `filasJson`, sus huellas y la hora original de comprobación. Las horas son milisegundos absolutos desde la época Unix. La vigencia termina al cumplirse dos horas desde `comprobada` o en el primero de los vencimientos explícitos, lo que suceda antes.

| Código de salida | Acción |
|---|---|
| 0 | Publicación activa. Verificá que coincidan la versión y el catálogo esperado |
| 2 | Publicación retenida. Revisá el motivo y obtené una comprobación nueva de ARM, estrictamente posterior al último bloqueo |
| 1 | No se pudo verificar el resultado. Suspendé la prueba, comprobá la base y corregí la conexión antes de reanudar |

La publicación se procesa bajo bloqueo de fila y transacción. Un bloqueo de origen, una entrada malformada, una versión anterior o una huella diferente para la misma versión suspenden la publicación y retiran las filas. Repetir una entrada activa idéntica conserva el vencimiento. No se habilita una versión anterior como respaldo. Ante una falla de infraestructura no puede garantizarse que se haya grabado la suspensión.

Esta entrega permite una importación puntual. No instala tareas, no lee la red y no sincroniza automáticamente. Para una prueba prolongada hace falta renovar manualmente la exportación aprobada, incluyendo cualquier estado bloqueado. Para descartar el ensayo, detené la copia y eliminá la instancia descartable según el procedimiento de Tecnología.
