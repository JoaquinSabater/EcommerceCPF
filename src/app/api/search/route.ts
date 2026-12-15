import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/data/mysql';
import jwt from 'jsonwebtoken';
import { getRateLimiter, RateLimitConfigs } from '@/lib/rate-limit';
import { catalogIndex } from '@/lib/catalogIndex';
import { buscar } from '@/lib/catalogSearch';

// La ampliación solo se aplica a un tipo explícito y un modelo inequívoco.
// Los textos libres, el SKU exacto y las consultas ambiguas mantienen el recorrido habitual.
function modeloParaAccesorios(termino: string) {
  if (process.env.GUEST_SEARCH_V151 !== '1' || termino.length > 96) return null;
  const texto = termino.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const match = /^(?:fundas?|carcasas?|cases?|(?:protectores|protector|vidrios?) (?:de |para )?(?:camaras?|lentes?|pantallas?)) (?:para )?(?:samsung |galaxy |motorola |moto )?([agsmjteckf])[ -]?(\d{1,3}[a-z]?)$/.exec(texto);
  return match ? [match[1], match[2]].map(s => s.toUpperCase()) : null;
}

type Fila = {
  codigo_interno: string;
  item: string;
  marca_nombre: string;
  modelo: string;
  categoria_busqueda: string | null;
  de_a_10: number;
  stock_real: number;
};

function seleccionarAccesorios(filas: Fila[], q: string) {
  const rules = catalogIndex();
  const candidatos = filas.filter(r => r.categoria_busqueda &&
    r.codigo_interno && r.item && r.modelo && r.marca_nombre &&
    Number(r.stock_real) >= (Number(r.de_a_10) === 1 ? 10 : 1))
    .map(r => rules.apply({
      sku: r.codigo_interno, title: r.item, brand: r.marca_nombre, model: r.modelo,
      category: r.categoria_busqueda!, description: [r.item, r.marca_nombre, r.modelo].join(' '),
      fila: r
    }));
  const aptas = new Set(buscar(candidatos, {q}).productos.map(p => p.fila));
  // No cambiar prioridad ni exponer el campo auxiliar en la respuesta de la tienda.
  return filas.filter(r => r.categoria_busqueda === null || aptas.has(r))
    .map(({categoria_busqueda: _categoria, ...fila}) => fila);
}

const JWT_SECRET = process.env.JWT_SECRET || 'tu-secret-key';

async function verificarContenidoEspecial(request: NextRequest): Promise<boolean> {
  try {
    const prospectoToken = request.cookies.get('prospecto_token')?.value;
    if (prospectoToken) {
      console.log('🚫 Prospecto detectado - Contenido especial BLOQUEADO');
      return false;
    }
    
    const authUser = request.cookies.get('auth_user')?.value;
    
    if (!authUser) {
      return false;
    }
    
    const userData = JSON.parse(decodeURIComponent(authUser));
    const tieneAcceso = userData.contenidoEspecial === 1;
    console.log(`🔒 Usuario autenticado - Contenido especial: ${tieneAcceso ? 'PERMITIDO' : 'BLOQUEADO'}`);
    return tieneAcceso;
    
  } catch (error) {
    console.error('Error verificando contenido especial:', error);
    return false;
  }
}

export async function GET(request: NextRequest) {
  // 🔥 CRÍTICO: Rate limiting para prevenir DoS por búsquedas masivas
  const ip = request.headers.get('x-forwarded-for') || 
             request.headers.get('x-real-ip') || 
             'unknown';
  
  const limiter = getRateLimiter();
  const { allowed, remaining } = limiter.check(
    `search:${ip}`,
    RateLimitConfigs.search.maxRequests,
    RateLimitConfigs.search.windowMs,
    RateLimitConfigs.search.blockDurationMs
  );

  if (!allowed) {
    console.warn(`🚨 BÚSQUEDA BLOQUEADA - IP: ${ip}`);
    return NextResponse.json(
      { error: RateLimitConfigs.search.message, results: [] },
      { status: 429 }
    );
  }

  try {
    const url = new URL(request.url);
    const query = url.searchParams.get('q');

    if (!query || query.trim().length < 3) {
      return NextResponse.json({ 
        success: false,
        message: 'Debe proporcionar al menos 3 caracteres para buscar',
        results: [] 
      });
    }

    const tieneContenidoEspecial = await verificarContenidoEspecial(request);
    console.log(`🔒 Usuario tiene contenido especial: ${tieneContenidoEspecial}`);

    const termino = query.trim();
    console.log(`🔍 API Search - Término recibido: "${termino}"`);

    const palabras = termino.split(' ').filter(palabra => palabra.trim().length > 0);
    console.log(`📝 Palabras a buscar: [${palabras.join(', ')}]`);

    if (palabras.length === 0) {
      return NextResponse.json({ 
        success: false,
        message: 'Término de búsqueda inválido',
        results: [] 
      });
    }

    const condiciones: any[] = [];
    const parametros = [];

    palabras.forEach(palabra => {
      condiciones.push(`(
        a.codigo_interno LIKE ? OR 
        i.nombre LIKE ? OR 
        m.nombre LIKE ? OR 
        a.modelo LIKE ? OR
        d.descripcion LIKE ?
      )`);
      parametros.push(
        `%${palabra}%`,  // codigo_interno
        `%${palabra}%`,  // item nombre
        `%${palabra}%`,  // marca nombre  
        `%${palabra}%`,  // modelo
        `%${palabra}%`   // descripcion
      );
    });

    const modelo = modeloParaAccesorios(termino);
    let whereClause = condiciones.join(' AND ');
    const alcance = 'COALESCE(s.categoria_principal_id, 0) = 1 AND COALESCE(d.contenido_especial, 0) = 0 AND COALESCE(a.es_pesificado, 1) = 0';
    if (modelo) {
      // Mantener el filtro literal en otros rubros, artículos especiales y pesificados.
      // Reducir por modelo antes del cálculo de existencias. Nunca cargar el catálogo entero.
      whereClause = `((${whereClause}) AND NOT (${alcance}))
        OR ((${alcance}) AND UPPER(a.modelo) IN (?, ?, ?)
            AND a.ubicacion <> 'SIN STOCK' AND a.precio_venta > 0)`;
      parametros.push(modelo.join(''), modelo.join('-'), modelo.join(' '));
    }

    const filtroContenidoEspecial = tieneContenidoEspecial 
      ? '' // Si tiene acceso, mostrar todos los items
      : 'AND (d.contenido_especial = 0 OR d.contenido_especial IS NULL)'; // Si no tiene acceso, solo items normales

    const sqlFinal = `
      SELECT DISTINCT
        a.codigo_interno,
        i.id as item_id,
        i.nombre AS item,
        i.de_a_10,
        a.modelo,
        m.nombre AS marca_nombre,
        a.precio_venta,
        calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno) AS stock_real,
        a.ubicacion,
        d.foto1_url,
        d.foto_portada,
        d.descripcion,
        d.contenido_especial,
        CONCAT(m.nombre, ' ', a.modelo) AS marca_modelo_completo,
        a.item_id,
        a.marca_id,
        i.disponible
        ${modelo ? `, CASE WHEN ${alcance} THEN COALESCE(s.nombre, '') ELSE NULL END AS categoria_busqueda` : ''}
      FROM articulos a
      INNER JOIN items i ON a.item_id = i.id
      ${modelo ? 'LEFT JOIN subcategorias s ON s.id = i.subcategoria_id' : ''}
      INNER JOIN marcas m ON a.marca_id = m.id
      LEFT JOIN item_detalle d ON a.item_id = d.item_id
      WHERE i.disponible = 1
      AND (${whereClause})
      ${filtroContenidoEspecial}
      HAVING stock_real > 0
      ORDER BY 
        CASE
          WHEN CONCAT(m.nombre, ' ', a.modelo) LIKE ? THEN 1
          WHEN ${palabras.map(() => `CONCAT(m.nombre, ' ', a.modelo) LIKE ?`).join(' AND ')} THEN 2
          WHEN a.modelo LIKE ? THEN 3
          WHEN CONCAT(m.nombre, ' ', a.modelo) LIKE ? THEN 4
          WHEN i.nombre LIKE ? THEN 5
          WHEN m.nombre LIKE ? THEN 6
          ELSE 7
        END,
        m.nombre, a.modelo, i.nombre
    `;

    const terminoCompleto = termino.trim();
    parametros.push(`%${terminoCompleto}%`);
    
    palabras.forEach(palabra => {
      parametros.push(`%${palabra}%`);
    });
    
    const ultimaPalabra = palabras[palabras.length - 1];
    parametros.push(`%${ultimaPalabra}%`);
    
    const primeraPalabra = palabras[0];
    parametros.push(`%${primeraPalabra}%`);
    
    parametros.push(`%${terminoCompleto}%`);
    parametros.push(`%${primeraPalabra}%`);

    console.log(`🔍 Ejecutando consulta con ${parametros.length} parámetros`);
    console.log(`🔒 Filtro contenido especial aplicado: ${!tieneContenidoEspecial ? 'SÍ' : 'NO'}`);

    const [encontrados]: any = await db.query(sqlFinal, parametros);
    const rows = modelo ? seleccionarAccesorios(encontrados, termino) : encontrados;

    console.log(`✅ Resultados encontrados: ${rows.length}`);
    
    if (rows.length > 0) {
      console.log('📦 Primeros resultados (ordenados por relevancia):');
      rows.slice(0, 8).forEach((row: any, index: number) => {
        const marcaModelo = `${row.marca_nombre} ${row.modelo}`;
        const esEspecial = row.contenido_especial === 1;
        const coincideExacto = marcaModelo.toLowerCase().includes(terminoCompleto.toLowerCase());
        console.log(`   ${index + 1}. [${marcaModelo}] ${row.item} ${coincideExacto ? '🎯' : ''} ${esEspecial ? '🔒' : ''}`);
      });
    }

    return NextResponse.json({ 
      success: true,
      results: rows,
      query: termino,
      total: rows.length,
      debug: {
        palabrasBuscadas: palabras,
        terminoCompleto,
        tieneContenidoEspecial,
        filtroAplicado: !tieneContenidoEspecial,
        condicionesGeneradas: condiciones.length,
        parametrosEnviados: parametros.length
      }
    });

  } catch (error) {
    console.error('❌ Error en búsqueda:', error);
    return NextResponse.json(
      { 
        success: false,
        error: 'Error interno del servidor', 
        message: 'Error al buscar artículos',
        results: [] 
      },
      { status: 500 }
    );
  }
}
