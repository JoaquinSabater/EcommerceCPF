# Acceso individual a Fotos · 1.6.9

**16/12/2026 · Sistemas · Entrega de pruebas**

Último cambio — Panel independiente para operadores de fotos, con activación individual, baja y registro de cada cambio de imagen. Esta rama parte directamente de [1.6.7](../pedido167/LEEME.md). El adaptador de cuentas de 1.6.8 queda separado.

## Alcance de la cuenta

Cada operador ingresa por `/fotos` con usuario propio. Puede buscar ítems por nombre o por número exacto precedido de #, consultar la portada y las cuatro posiciones de galería, cargar fotos o reemplazarlas. Se conserva la validación de JPG, PNG y WebP de hasta 5 MiB y la revisión de la imagen antes de guardar.

La sesión de Fotos es exclusiva. No habilita la administración general, el editor de texto, la disponibilidad, precios, clientes, pedidos ni el ERP. Usar una ventana privada distinta de cualquier sesión comercial o administrativa. Tampoco otorga acceso directo al almacenamiento de imágenes. No hay usuario compartido ni contraseña predeterminada.

## Preparación de la réplica por Sistemas

1. Comprobar la revisión instalada, respaldar la réplica y usar el almacenamiento de imágenes de ensayo. Revisar los requisitos de fotos de 1.6.7 sobre `items` e `item_detalle`. Usar una base aislada con acceso de aplicación limitado. No ejecutar la migración sobre la base en servicio durante esta prueba.
2. Aplicar una sola vez [estructura.sql](estructura.sql) en la réplica. Crea tres tablas independientes para operadores, sesiones y eventos. No crea clientes ni vendedores. Verificar que las tres sean InnoDB y que el usuario de ejecución pueda consultar ítems, operar con las sesiones, actualizar la autenticación e insertar eventos. Reservar la provisión de operadores a Sistemas.
3. Mantener ambas opciones de fotos de 1.6.7. Agregar las de personal. Compilar con `NEXT_PUBLIC_ADMIN_PHOTOS_V167=1` y `NEXT_PUBLIC_PHOTOS_STAFF_V169=1`. En el servidor, habilitar `ADMIN_PHOTOS_V167=1` y `PHOTOS_STAFF_V169=1`. Definir `PHOTOS_STAFF_ORIGIN` con el origen HTTPS exacto de la réplica, sin ruta ni barra final. Verificar que coincida con el origen visto por la aplicación detrás del proxy. Si falta alguna opción, el panel o las rutas quedan cerrados.
4. La utilidad [operador.cjs](operador.cjs) lee la configuración de conexión del proceso como la tienda. Verificar el destino antes de ejecutarla. Usar un directorio privado, exclusivo del responsable de entrega de la activación, fuera de Git y de la carpeta pública. Con un usuario ficticio ejecutar desde la raíz del proyecto, por ejemplo

```sh
node scripts/guest/fotos169/operador.cjs estado fotos.ensayo
node scripts/guest/fotos169/operador.cjs alta fotos.ensayo "$HOME/privado/fotos-ensayo.unuso"
node scripts/guest/fotos169/operador.cjs estado fotos.ensayo
```

El alta requiere que el usuario sea nuevo y que el archivo de salida no exista. El archivo se crea con acceso exclusivo para su propietario. La activación dura 24 horas y sirve una sola vez. La utilidad no imprime el código. Entregarlo exclusivamente al titular verificado por un canal privado aprobado, fuera de chats, registros, repositorios y enlaces. Retirar esa copia privada luego del uso conforme a la política interna.

## Primer ingreso y verificación

- Abrir `/fotos`, elegir la opción de primer ingreso y usar la activación para definir una clave personal. Verificar que el estado pase de pendiente a activo y que no se pueda reutilizar el código. La sesión dura 30 minutos. Un nuevo ingreso invalida la anterior. Después de cinco intentos fallidos el acceso se pausa 15 minutos.
- Buscar un ítem de prueba por nombre y por número. Cargar la portada y una foto de galería. Verificar el resultado en el catálogo de la réplica y cotejar operador, ítem, posición y fecha en `fotos_eventos_169`. Los datos comerciales deben permanecer iguales.
- Confirmar que el operador carezca de acceso a administración, pedidos y cambios de precios o disponibilidad. Verificar el panel de administración original en otra sesión y comprobar que funcionen el cierre, la baja y la revocación durante una carga.
- Dar de baja al usuario ficticio después de la prueba. Para el titular real, ejecutar el alta individual solo en el entorno autorizado, con un identificador propio y una activación distinta. Cada titular define su clave. Nunca probar con las credenciales del titular.

## Baja, recuperación y reversión

```sh
node scripts/guest/fotos169/operador.cjs baja fotos.ensayo
node scripts/guest/fotos169/operador.cjs estado fotos.ensayo
```

La baja invalida credencial, activación y sesión sin borrar el historial. Ante pérdida de una activación o clave, Sistemas puede usar `reiniciar` con un archivo nuevo solo después de verificar identidad y autorización. El reinicio también rehabilita una cuenta dada de baja. Si una emisión queda sin confirmar, consultar el estado antes de actuar.

Para revertir, cerrar sesiones mediante baja, deshabilitar las dos opciones de personal y restaurar la revisión previa con las opciones de fotos originales. Conservar tablas, historial y referencias de fotos. Una interrupción luego de almacenar una imagen puede dejar un archivo sin vincular. Revisar las referencias antes de cualquier limpieza.

## Ensayos aislados

Usar los requisitos de laboratorio de 1.6.7 con Node 24, TypeScript, dependencias instaladas, Playwright y Chrome. El ensayo de base requiere MySQL 8 y la variable de laboratorio MYSQL_TEST_HOME. Usar una copia limpia sin configuración privada.

```sh
node --test scripts/cart-guest-*169.test.cjs scripts/cart-guest-admin167.test.cjs
node scripts/guest/fotos169/panel.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/fotos169/mysql.cjs
node scripts/guest/pedido167/fotos-ui.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/pedido167/fotos-mysql.cjs
node scripts/guest/erp/ensayar.cjs
```

Los ensayos usan imágenes, usuarios y artículos ficticios. La validación del proveedor de almacenamiento y de la dirección HTTPS real de la réplica queda a cargo de Sistemas.
