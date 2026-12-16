# Carrito 1.6.8 · Cuentas existentes en web y WhatsApp

**16/12/2026 · Equipo de Sistemas · Rama de laboratorio**

Último cambio — La revisión, el estado y la confirmación de cuentas existentes pasan por un único adaptador de ensayo. Incluye la [1.6.7](../pedido167/LEEME.md) con catálogo por diseño, recompra y administración de fotos.

## Alcance

La tienda identifica la sesión y conserva la selección. El ERP resuelve habilitación, primera compra o recompra, vendedor, precios, disponibilidad, condiciones y registro del preliminar. La tienda verifica la integridad de la respuesta y mantiene el mínimo vigente según la clasificación recibida. La sesión y el vínculo con la oportunidad conservan los controles previos. El catálogo sigue siendo una referencia hasta la revisión.

La integración de cuentas usa un **contrato provisional**. El transporte de esta rama sólo habla con un simulador local. Quedan pendientes la especificación, la autenticación del servidor y la validación en réplica. El alta invitada sin cuenta conserva su circuito previo. Una primera compra histórica que ya vinculó una cuenta por el recorrido anterior requiere conciliación antes de cambiar de modalidad.

## Ensayo reproducible

Usar copia de pruebas sin archivos de configuración privados y con las dependencias del proyecto. Desde la raíz, con Node 24 y TypeScript instalado, ejecutar

```sh
node --test scripts/cart-guest-web168.test.cjs scripts/cart-guest-wa168.test.cjs scripts/cart-guest-ui168.test.cjs
node --test scripts/guest/erp168/ensayo.cjs
node scripts/guest/differences/pruebas.cjs
node node_modules/typescript/bin/tsc --noEmit --incremental false
```

El primer grupo ejecuta las rutas y los componentes con respuestas simuladas. El segundo crea un servidor temporal en la misma máquina, usa el transporte HTTP real de esta rama y lo apaga al finalizar. Las dos pruebas preparan internamente su configuración y usan datos ficticios. No requieren un ERP activo, credenciales reales ni envíos de WhatsApp.

Para el recorrido anterior, usar las pruebas de 1.6.7 con sus dependencias de MySQL aislado y Chrome. El nuevo modo está apagado de origen. Para ensayos adicionales, el servidor y el navegador se preparan juntos con GUEST_ERP_V168, NEXT_PUBLIC_GUEST_ERP_V168, GUEST_ACCOUNT_V165 y NEXT_PUBLIC_GUEST_ACCOUNT_V165 en 1, además de las opciones de tienda y del canal correspondiente. GUEST_CART_CHECKOUT controla por separado el cierre. GUEST_ERP_168_LAB_PORT admite sólo un puerto local de laboratorio. Con el modo activo, una configuración incompleta o una falla impide cerrar. No hay pase automático a un pedido local.

## Interfaz a contrastar en réplica

El [adaptador](../../../src/lib/erpTransport168.ts) concentra el transporte y el [servicio](../../../src/lib/erp168.ts) comprueba las respuestas. Los nombres siguientes son internos, sujetos a traducción cuando se reciba la especificación oficial.

- Cada respuesta corresponde exactamente a la versión de interfaz, acción, canal, cuenta, operación y huella de la selección solicitados. La operación permanece estable. La huella incluye cantidades y versión del enlace. Un cambio de identidad o de contenido de una operación registrada exige conciliar.
- **status** consulta por referencia, incluidos los acuses anteriores a la migración. Devuelve empty únicamente cuando se descartaron registro y envío en curso, pending ante incertidumbre o recorded con el número del preliminar. Un acuse previo válido tiene prioridad sobre una cotización vencida o un faltante posterior.
- **review** recibe códigos y cantidades. Devuelve una decisión habilitada, tipo de compra, vigencia, revisión opaca de todas las condiciones, renglones y total en centavos de USD. El orden coincide con la solicitud. La revisión debe ser estable mientras siga vigente la misma decisión y cambiar ante una variación comercial relevante. Si hay diferencias se requiere nueva conformidad.
- **confirm** recibe la referencia, los artículos y la revisión luego de revalidar la cuenta y la conformidad. El ERP debe verificar todo de nuevo en la transacción que genera el preliminar y asegurar unicidad por operación, incluso en simultáneo y entre versiones. El acuse identifica operación, revisión, pedido y si es repetido. No se duplican pedidos ni se generan avisos de venta desde el canal. Ante una respuesta incierta se consulta el estado sin reenviar.
- Un rechazo explícito puede indicar cuenta, stock, cambio de condiciones o referencia usada. Una respuesta incompleta, inconsistente o fuera de plazo nunca equivale a aprobación.

## Validación antes de integrar

1. Comparar contra ejemplos oficiales para cuenta humana y cuenta atendida por ARM, en ambos canales. Verificar primera compra y recompra, condiciones, precios, mínimos, entrega, conciliación, stock y permisos. El ERP debe conservar la asignación que corresponda.
2. Con 20 códigos y 83 unidades por USD 205 simular cambios de precio y stock, cierre simultáneo, cambio de sesión, caída antes y después de registrar, y recuperación desde el mismo enlace. Verificar un único preliminar, sin doble reserva, alta, captación ni aviso. Comparar comisiones e informes con la referencia anterior. Confirmar qué servicio envía cada aviso.
3. Conciliar operaciones abiertas y acuses de versiones anteriores. Probar el circuito de invitados por separado. Detener la integración ante divergencias de contrato, atribución o registro.

Para volver atrás, pausar confirmaciones en ambos canales, consultar y conciliar las referencias pendientes, conservar sus comprobantes y restaurar cliente y servidor de 1.6.7 juntos. No mezclar versiones activas, borrar borradores ni reenviar pedidos para recuperar estados.
