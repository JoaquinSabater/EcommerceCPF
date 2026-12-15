-- rc.4 | Diagnóstico agregado posterior a scripts/guest/erp/instalar.cjs en la copia.
-- Las decisiones se cargan con scripts/guest/erp/dictamen.cjs. Nunca listar titulares.
SELECT COUNT(*) AS verificaciones,
       COUNT(CASE WHEN alta_verificada=1 AND condiciones_verificadas=1 AND recompra_verificada=0 THEN 1 END) AS iniciales,
       COUNT(CASE WHEN alta_verificada=1 AND condiciones_verificadas=1 AND recompra_verificada=1 THEN 1 END) AS recurrentes
FROM carrito_invitado_habilitacion;
