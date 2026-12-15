# Primera compra sin vendedor asignado

**1.5.6 · 15/12/2026 · Tecnología · Responsables de ERP y tienda**

Último cambio — Ensayo de captación digital por el ARM con una habilitación específica para la primera compra. El vendedor de la cuenta y del pedido preliminar debe quedar en `NULL`.

## Verificación inicial en la réplica

Usá una réplica saneada y descartable, con las salidas deshabilitadas. Seguí la [guía de ensayo](GUIA.md) para preparar MySQL 8 con la base `cpf_carrito_ensayo`, sin TCP, eventos ni disparadores, y una cuenta de ensayo con visibilidad de metadatos. Configurá `GUEST_TEST_SOCKET` y los datos del usuario de ensayo fuera del repositorio. Mantené apagadas las opciones de compra sin vendedor y de confirmación.

Desde la raíz de la copia, ejecutá estos controles de solo lectura antes de instalar cualquier objeto de integración.

~~~sh
node scripts/guest/erp/verificar-primera.cjs
node scripts/guest/erp/instalar.cjs --verificar
~~~

El primer comando informa la estructura de las cuatro tablas, la cantidad visible de disparadores y los `motivos` de bloqueo. Interpretá su código de salida así.

| Código | Resultado y acción |
|---|---|
| 0 | Estructura compatible a primera vista. Falta comprobar las reglas del ERP y las operaciones de punta a punta. |
| 1 | Verificación inconclusa. Revisá el entorno y conservá el borrador. |
| 2 | Hay un bloqueo. Registrá la tabla o el control que lo causa y conservá el borrador. |

`clientes` y `pedido_preliminar` requieren `vendedor_id` anulable. En `pedidos` y `remitos`, si existe la columna, también debe admitir `NULL`. Las cuatro tablas deben usar InnoDB. Si hay un bloqueo, evitá alterar el esquema, completar con cero o asignar una cuenta genérica para pasar la prueba.

El informe también detalla `prospecto_id`. En `clientes` debe existir y puede ser obligatorio si queda vinculado al prospecto correcto. En `pedido_preliminar` debe existir y admitir `NULL` porque el pedido se registra a nombre del cliente ya habilitado. Si falta alguno de esos campos o el preliminar obliga a cargar un prospecto, la prueba queda bloqueada.

## Qué validar con un caso ficticio

1. Confirmá que se pueda dar de alta un comercio autorizado con acceso único, sin cartera y con vendedor nulo. Verificá los controles de identidad, duplicados, alta y condiciones comerciales. El chatbot y el ARM carecen de permisos para aprobarlos.
2. Revisá si el ERP acepta ese cliente durante la creación y consulta del preliminar, su conversión en pedido, la conciliación, el remito, el despacho y los informes. Revisá las validaciones de la aplicación y los listados que podrían omitir registros sin vendedor. Usá las funciones habituales del ERP de ensayo y datos ficticios. El carrito solo genera el preliminar.
3. En una copia aislada ya preparada con los objetos de ensayo y con las comprobaciones anteriores favorables, probá `GUEST_ARM_V156=1` y `GUEST_ARM_WITHOUT_SELLER_V156=1`. Ambas opciones están apagadas por defecto. Para confirmar se requiere además `GUEST_CART_CHECKOUT=1` y el circuito de enlace habilitado.
4. Verificá que un único preliminar, su detalle, el acuse y la actualización de la oportunidad se guarden juntos. Repetí la confirmación. Debe recuperarse el mismo número. Una segunda intención tiene que quedar retenida. La confirmación del carrito tampoco acredita el pago, la entrega, la recompra ni la asignación de cartera.
5. Devolvé el resultado por etapa, con la primera regla que bloquee, si la hubiera. Adjuntá solo evidencias sintéticas. Al terminar, apagá las opciones y descartá la instancia de ensayo.

## Dictamen del ERP

El módulo interno `arm.cjs` expone `registrarPrimera(conexion, dictamen)` a la integración de ensayo. Usá una conexión dedicada y sin transacción activa. La tienda y el navegador no escriben dictámenes. El alta aprobada del CRM y la habilitación del ERP son verificaciones independientes.

| Dato | Control |
|---|---|
| `cliente_id`, `auth_id` | Cuenta habilitada con una única identidad de acceso. Se excluyen administradores y distribuidores. |
| `serie`, `titular` | Identificadores opacos de 32 caracteres hexadecimales en minúscula para el mismo trámite y titular. |
| `revision`, `referencia` | Revisión positiva creciente por cliente, compartida con el circuito con vendedor. Referencia única de 8 a 64 caracteres alfanuméricos, guion o guion bajo. |
| `alta_verificada`, `condiciones_verificadas`, `primera_verificada` | Los tres indicadores requieren una decisión previa afirmativa de la fuente responsable. No se infiere una primera compra de la ausencia de historial. |
| `comprobada`, `vence` | Milisegundos Unix. Validez máxima de dos horas. |

El importador devuelve `verificada`, `retenida` o `revocada`. Para revocar, usá solo `cliente_id`, una `revision` posterior y `revocar: true`. Si la operación falla, suspendé el ensayo y verificá el estado de la fuente. Una habilitación anterior queda invalidada cuando se registra una revisión posterior.

La tienda vuelve a comprobar el dictamen durante el vínculo, la revisión y el cierre. Cualquier pedido, preliminar, acuse con pedido o remito normal previo impide esta vía. Se mantiene el mínimo de USD 200 en mercadería, además de las validaciones de lista, precio, stock, lotes y acceso. El circuito de cuentas con vendedor conserva su propia habilitación.

## Prueba automática independiente

Con las dependencias y `MYSQL_TEST_HOME` de la guía de ensayo, ejecutá desde la raíz de la copia.

~~~sh
node --test scripts/guest/erp/arm.test.cjs
python3 scripts/guest/mysql/aislado.py scripts/guest/erp/primera.cjs
~~~

El segundo comando crea una base temporal con datos ficticios. Solo allí simula esquemas con y sin vendedor obligatorio. Comprueba las restricciones, la revocación, la reversión conjunta ante un fallo y las confirmaciones simultáneas. Estas pruebas no acreditan compatibilidad con la réplica del ERP.
