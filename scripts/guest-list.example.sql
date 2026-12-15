-- Contrato de lectura, ejemplo para un entorno que ya exponga la publicación
-- validada. Sustituir la fuente por la vista aprobada. No crea un sincronizador.
-- El nombre ARM_Accesorios identifica la tabla lógica en n8n, no garantiza
-- que dicha tabla se encuentre en la base de datos de la tienda.
CREATE SQL SECURITY INVOKER VIEW carrito_invitado_lista_arm AS
SELECT archivo, estado, version, comprobada, cantidad, shaFilas, filasJson
FROM ARM_Accesorios;
