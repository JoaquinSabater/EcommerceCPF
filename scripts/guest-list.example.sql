-- rc.4 | Diagnóstico opcional posterior a scripts/guest/erp/instalar.cjs en la copia.
-- La publicación se importa con scripts/guest/erp/lista.cjs. No requiere n8n dentro de MySQL.
SELECT estado, version, cantidad, comprobada, vence, venceEn
FROM carrito_invitado_lista_arm;
