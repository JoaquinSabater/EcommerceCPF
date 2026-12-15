# Carrito de invitados 1.6.2 · Ajustes de cantidades

**15/12/2026 · Sistemas · Base común 1.6.1 (700c58d) · Solo para réplica**

Último cambio — El comprador ve cuánto se puede ofrecer, acepta o modifica los ajustes y puede completar el mínimo sin perder los demás artículos. Se conserva la demanda insatisfecha de la primera compra por código.

## Límites y controles

- Partir de la [copia aislada de 1.6.1](../quick161/LEEME.md). Sin dependencias nuevas. Instalar las [tablas de demanda](DEMANDA.md) en una copia nueva después del esquema de alta. Activar GUEST_STOCK_V162=1 y NEXT_PUBLIC_GUEST_STOCK_V162=1 al compilar y ejecutar. Mantener habilitada la publicación de precios. Los pedidos permanecen en dólares.
- El invitado ve las diferencias antes de la ficha y nuevamente si cambian las existencias al confirmar. Se conserva la información ingresada en memoria durante el ajuste. El servidor verifica identidad, revisión del enlace, oferta, cantidades, vigencia y múltiplos antes de guardar. El tope de esta revisión es de 20 códigos por enlace de invitado de WhatsApp y 250 en la web. Si se agotan todos, volver al carrito o consultar al equipo para reconstruir la selección.
- La propuesta permite elegir un complemento por vez. Prioriza cubrir el mínimo dentro del surtido sugerido. Una alternativa compatible se identifica por el artículo al que corresponde. Volver a revisar para sumar otro complemento. La tienda no sustituye modelos ni acepta nuevos precios en nombre del comprador.
- El acceso con cuenta puede aplicar cantidades en las diferencias y revisar de nuevo. El registro de demanda y la propuesta ampliada corresponden al circuito de primera compra como invitado. La consulta no reserva mercadería. Después del ingreso se mantiene la retención del ERP y se conserva el preliminar original. Las tandas parciales son de códigos completos.
- El registro de la réplica es de ensayo. Validar en el ERP los documentos y unidades netas por artículo y la separación de pruebas internas antes de habilitar indicadores comerciales.

## Ensayo

~~~sh
python3 scripts/guest/mysql/aislado.py scripts/guest/stock162/pruebas.cjs
node scripts/guest/integral/ejecutar.cjs --busqueda --fichas --galeria --rendimiento --whatsapp --arm1510 --rapido --pesos --stock
~~~

Probar los 20 modelos originales con 83 unidades por USD 205. Ofrecer 3 de las 6 unidades del código PROTEC20, bajar a USD 197,50 y agregar una unidad elegida de USD 2,50. Comprobar el bloqueo bajo USD 200, el cambio de disponibilidad durante la confirmación, la respuesta perdida, la carga por múltiplos y cinco faltantes juntos. Validar la ausencia de duplicados y el pase anterior de 12 y 8 códigos.

## Integración y recuperación

Esta rama es independiente de la 1.6.3. Para el ensayo conjunto integrar ambas en una tercera copia de prueba desde la base común, instalar ambos esquemas y agregar --avisos al segundo comando. Verificar los precios, saldos de stock, los dos pases y el seguimiento por el titular. Si se precisa volver atrás, desactivar las dos opciones de stock y recompilar o usar 700c58d en una copia separada. Conservar y conciliar las solicitudes, decisiones y acuses. Sin despliegue.
