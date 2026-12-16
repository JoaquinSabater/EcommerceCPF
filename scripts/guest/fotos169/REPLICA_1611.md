# Fotos compartidas en réplica · 1.6.11

**16/12/2026 · Sistemas · Sólo pruebas**

Último cambio — La réplica usa una cuenta de almacenamiento de ensayo para el editor, las miniaturas y la galería. El editor de texto deja intactas las imágenes.

## Preparar

1. Seguir [el procedimiento de Fotos](LEEME.md) con un operador ficticio y un único esquema de ensayo. El ERP y la tienda deben consultar la misma fila de `item_detalle` por `item_id`. Mantener las posiciones `foto_portada`, `foto1_url`, `foto2_url`, `foto3_url` y `foto4_url`. Ante más de una fila, resolver el duplicado antes de editar. No duplicar las tablas de sesiones ni de eventos existentes.
2. Configurar el mismo destino **de prueba** en el ERP y en la tienda. Usar en compilación y ejecución los pares de Fotos 1.6.7 y 1.6.9, `GUEST_REPLICA_V1610=1` y `NEXT_PUBLIC_GUEST_REPLICA_V1610=1`. Establecer `CLOUDINARY_CLOUD_NAME` y `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` con **el mismo nombre** de la cuenta de ensayo. Sólo los servidores deben tener los permisos de carga de esa cuenta. Nunca incluir credenciales en variables públicas. Para el catálogo con galería activar también `GUEST_ERP_SHEETS=1` y `GUEST_GALLERY_V153=1`.
3. Verificar que sea un entorno independiente y que el ERP escriba con control de versión. El carrito rechaza la cuenta habitual, nombres de destino distintos y opciones de réplica incompletas. En esos casos se ocultan las imágenes y el editor devuelve 503. El editor anterior conserva el resto de los campos y omite las cinco posiciones. La ruta antigua de carga se bloquea.

## Verificar

- Usar sesiones separadas para el operador de Fotos y el administrador del ERP. Cambiar una portada en el ERP y comprobar la ficha, la miniatura de Pedido rápido y la galería en la tienda. Repetir en sentido inverso con la posición cuatro y portada referenciada a esa posición.
- Abrir la misma ficha en ambos editores. Tras guardar en uno, el otro debe devolver 409 al guardar con una versión anterior. Exigir relectura y elección explícita de la imagen. Comprobar un solo cambio por guardado aceptado en Fotos, con la identidad individual en `fotos_eventos_169`. El conflicto y la revocación de sesión no deben agregar eventos. Verificar que la edición de texto anterior no reponga imágenes desactualizadas.
- Confirmar la independencia de permisos de Fotos, del comprador y de administración. Comprobar que no cambien las demás posiciones ni los datos comerciales. El panel no reemplaza la cuenta propia de administración del ERP.

Con Node y MySQL de laboratorio preparados según el procedimiento anterior, ejecutar desde la raíz de una copia limpia

```sh
node --test scripts/cart-guest-fotos1611.test.cjs scripts/cart-guest-imagen169.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/fotos169/mysql.cjs
```

Estas pruebas usan un proveedor simulado y escrituras de prueba que representan al ERP. Falta verificar los dos editores, la lectura de los archivos y la reversión con el almacenamiento real de la réplica.

Para volver atrás, pausar ambos editores, verificar cambios pendientes y restaurar juntas las opciones, la compilación y la configuración anteriores. Conservar imágenes, referencias y eventos. Mantener cerrada la edición hasta confirmar la coincidencia del destino de prueba.
