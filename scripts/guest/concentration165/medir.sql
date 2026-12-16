-- 1.6.5 · Consulta interna de referencia para MySQL 8, sin escrituras.
-- El parámetro es la fecha de consulta en Buenos Aires, no la fecha UTC.
-- Ver LEEME.md para el contrato de movimientos normalizados. No publicar en la tienda.
WITH
corte AS (
  SELECT CAST(? AS DATE) AS hoy
),
publicacion AS (
  SELECT r.sku, MIN(r.desde) AS desde, MIN(r.hasta) AS hasta,
         MIN(r.unidades) AS unidades, MIN(r.centavos) AS centavos,
         COUNT(*) = 1 AND MIN(r.verificado) = 1 AS valida
  FROM carrito_invitado_ranking_arm r CROSS JOIN corte c
  WHERE r.desde = c.hoy - INTERVAL 14 DAY AND r.hasta = c.hoy - INTERVAL 1 DAY
  GROUP BY r.sku
),
movimientos AS (
  SELECT m.*,
         COUNT(*) OVER (PARTITION BY m.sku, m.movimiento) AS copias
  FROM erp_movimientos_arm_ensayo m
  JOIN publicacion p ON p.sku = m.sku
  WHERE (m.fecha_art BETWEEN p.desde AND p.hasta OR m.fecha_art IS NULL)
    AND (m.tipo <> 'ANULADA' OR m.tipo IS NULL)
),
por_comprador AS (
  SELECT sku, comprador,
         SUM(unidades) AS u, SUM(centavos) AS f,
         MIN(CASE WHEN verificado = 1 AND comprador > 0 AND fecha_art IS NOT NULL
                    AND movimiento > 0 AND copias = 1
                    AND ((tipo = 'VENTA' AND unidades > 0 AND centavos > 0)
                      OR (tipo = 'AJUSTE' AND unidades <= 0 AND centavos <= 0
                          AND (unidades < 0 OR centavos < 0)))
                  THEN 1 ELSE 0 END) AS confiable
  FROM movimientos
  GROUP BY sku, comprador
),
posiciones AS (
  SELECT sku, u, f, confiable,
         ROW_NUMBER() OVER (PARTITION BY sku ORDER BY u DESC, comprador) AS puesto_u,
         ROW_NUMBER() OVER (PARTITION BY sku ORDER BY f DESC, comprador) AS puesto_f
  FROM por_comprador
),
totales AS (
  SELECT sku, SUM(u) AS suma_u, SUM(f) AS suma_f,
         SUM(CASE WHEN u > 0 AND f > 0 THEN 1 ELSE 0 END) AS compradores,
         MIN(CASE WHEN confiable = 1 AND ((u > 0 AND f > 0) OR (u = 0 AND f = 0))
                  THEN 1 ELSE 0 END) AS completos,
         MAX(u) AS u1, SUM(CASE WHEN puesto_u <= 3 THEN u ELSE 0 END) AS u3,
         MAX(f) AS f1, SUM(CASE WHEN puesto_f <= 3 THEN f ELSE 0 END) AS f3
  FROM posiciones
  GROUP BY sku
),
control AS (
  SELECT p.sku, p.desde, p.hasta, t.compradores, t.suma_u, t.suma_f,
         t.u1, t.u3, t.f1, t.f3,
         CASE WHEN p.valida = 1 AND t.completos = 1
                   AND t.suma_u = p.unidades AND t.suma_f = p.centavos
              THEN 1 ELSE 0 END AS conciliado,
         t.u1 * 2 >= t.suma_u OR t.u3 * 5 >= t.suma_u * 4 AS por_unidades,
         t.f1 * 2 >= t.suma_f OR t.f3 * 5 >= t.suma_f * 4 AS por_importe
  FROM publicacion p LEFT JOIN totales t ON t.sku = p.sku
),
resultado AS (
  SELECT control.*,
         CASE WHEN conciliado = 0 THEN 'DATOS_INCOMPLETOS'
              WHEN compradores < 5 OR suma_u < 20 THEN 'MUESTRA_INSUFICIENTE'
              WHEN por_unidades AND por_importe THEN 'AMBAS'
              WHEN por_unidades THEN 'UNIDADES'
              WHEN por_importe THEN 'FACTURACION'
              ELSE 'NINGUNA' END AS motivo
  FROM control
)
SELECT sku, desde, hasta,
       CASE WHEN motivo IN ('DATOS_INCOMPLETOS','MUESTRA_INSUFICIENTE') THEN 'NO_MEDIDO'
            WHEN motivo = 'NINGUNA' THEN 'DISTRIBUIDO'
            ELSE 'CONCENTRADO' END AS estado,
       motivo,
       CASE WHEN conciliado = 1 THEN compradores END AS compradores,
       CASE WHEN conciliado = 1 AND compradores >= 5 AND suma_u >= 20
            THEN ROUND(100 * u1 / suma_u, 2) END AS pct_u1,
       CASE WHEN conciliado = 1 AND compradores >= 5 AND suma_u >= 20
            THEN ROUND(100 * u3 / suma_u, 2) END AS pct_u3,
       CASE WHEN conciliado = 1 AND compradores >= 5 AND suma_u >= 20
            THEN ROUND(100 * f1 / suma_f, 2) END AS pct_f1,
       CASE WHEN conciliado = 1 AND compradores >= 5 AND suma_u >= 20
            THEN ROUND(100 * f3 / suma_f, 2) END AS pct_f3
FROM resultado
ORDER BY sku
