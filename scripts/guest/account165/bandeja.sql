CREATE SQL SECURITY INVOKER VIEW arm_bandeja_165 AS
 SELECT b.* FROM arm_bandeja b
 WHERE NOT EXISTS (
   SELECT 1 FROM carrito_wa_borradores d
   WHERE d.serie=b.serie AND b.canal='whatsapp' AND b.etapa='prospecto'
     AND JSON_EXTRACT(d.estado,'$.existingFrom')=b.prospecto_id
     AND JSON_TYPE(JSON_EXTRACT(d.estado,'$.accountId'))='INTEGER'
     AND JSON_EXTRACT(d.estado,'$.accountId')>0
 );
