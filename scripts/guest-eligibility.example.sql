-- Contrato de consulta. Esta plantilla no crea ni modifica datos.
-- Conectar a la fuente oficial de habilitación del ERP en el entorno de prueba.
-- Se requiere una fila por cliente y señales 0 o 1 de tipo entero.
-- alta_verificada = 1 únicamente con alta completa aprobada por la empresa.
-- recompra_verificada = 0 primera compra, 1 recompra acreditada.
-- condiciones_verificadas = 1 si se puede cotizar la lista general tal cual.
-- Ante dudas devolver NULL o excluir la fila. Nunca usar valores por defecto.
-- Los datos fiscales, comprobantes y detalles de la cuenta quedan en el ERP.
-- El servicio consulta solo estas columnas y solo para el cliente autenticado.
SELECT cliente_id, alta_verificada, recompra_verificada, condiciones_verificadas
FROM carrito_invitado_habilitacion
WHERE 1 = 0;
