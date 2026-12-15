# Acceso a la primera compra · 1.6.3

**15/12/2026 · Sistemas · Laboratorio aislado**

Último cambio — Activación por correo tras la doble aprobación. Consulta privada de la solicitud, sus códigos y despachos en otro dispositivo.

## Circuito

1. El adaptador de [avisos](../notices163/) confirma la dirección y la autorización del canal. Emite el enlace exclusivamente para el primer correo de habilitación. La cuenta debe estar habilitada y coincidir con el cliente, el CUIT y la dirección originales. Se requieren las firmas vigentes de Ventas y Administración. Una diferencia de mercadería puede dejar el pedido en revisión sin impedir el alta.
2. En el mismo cierre de la preparación del aviso, `issueGuestAccess(cx, pedido, entrega)` devuelve una ruta relativa o `null`. Usar únicamente el origen HTTPS configurado por Sistemas para construir el enlace. Deshabilitar el seguimiento de enlaces del proveedor. El código viaja en el fragmento, se retira al abrir la pantalla y sólo se consume al crear la clave. Ninguna visita o vista previa del correo crea la cuenta.
3. La firma del enlace y la identidad se verifican en el servidor. Cada entrega puede repetir su enlace sin extender los 30 minutos de vigencia. Para reenviar tras el vencimiento, el equipo debe revalidar al titular y al destinatario y autorizar una referencia de entrega nueva, que invalida el enlace anterior. El ensayo no envía correos reales ni habilita un reenvío público.
4. El titular indica su CUIT y elige una clave. La creación en `clientes_auth` y el consumo del enlace se confirman juntos. Se utiliza bcrypt con costo 12 y se rechaza toda cuenta previa. Resolver las cuentas existentes por el circuito de acceso vigente.
5. En `/invitado/activar` se abre Mis pedidos con CUIT y contraseña. El servidor elige la solicitud de ese titular y vuelve a comprobar la cuenta. Sólo muestra la primera compra del piloto. Los estados distinguen alta, conversión parcial, registro completo y despacho acreditado por todos los remitos. El importe original mantiene su referencia en dólares. Consultar o cerrar la vista no confirma stock, pagos ni pedidos. El resumen se oculta al cerrar, salir o transcurridos cinco minutos. Para actualizar, ingresar nuevamente.

## Validar en la réplica

Conservar los controles de alta de 1.5.10. Aplicar `acceso.sql` sólo en una copia aislada nueva con `clientes_auth` compatible, una única cuenta por cliente, y acceso restringido. Revisar con Sistemas las columnas obligatorias y la unicidad antes de probar. Activar `GUEST_NOTICES_V163=1`, `NEXT_PUBLIC_GUEST_NOTICES_V163=1` y el origen HTTPS exacto de la copia en `GUEST_CART_ORIGIN`. El emisor usa una clave independiente en `GUEST_ACCESS_KEY_V163` de 32 bytes aleatorios en hexadecimal. El banco genera una por corrida. Nunca guardar enlaces, claves o datos del comprador en registros de prueba.

Desde la raíz de la copia con el entorno de [1.6.1](../quick161/LEEME.md) preparado, ejecutar

~~~sh
node scripts/guest/acceso.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/notices163/pruebas.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --avisos
~~~

Cotejar los 20 códigos y 83 unidades, enlace vencido, reenvío, intento doble, CUIT ajeno y alta con clave previa. Comprobar la consulta desde un dispositivo nuevo, la caducidad de la pantalla y el despacho de ambas tandas.

## Alcance y recuperación

La consulta verifica la clave contra la identidad de tienda y no entrega una sesión general ni concede acceso a otros paneles. Se limita al entorno aislado, con rutas de prueba controladas. Antes de cualquier uso fuera del ensayo, Sistemas debe unificar los mecanismos de acceso, creación y recuperación de la tienda, verificar titularidad en todos ellos, cotejar bloqueos de cuentas y políticas vigentes, impedir vías alternativas y validar el adaptador de correo en un entorno autorizado.

Para desactivar, detener el emisor de prueba y desactivar ambas opciones de avisos y recompilar. Conciliar las solicitudes y avisos abiertos y conservar sus registros. No eliminar ni sobrescribir cuentas.
