import { db } from "./mysql";
import { Articulo,categorias,ArticuloPedido,Pedido} from "@/types/types";
import { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import type { DraftReceipt } from "@/lib/cartCheckout";
import {requireGuestLab} from '@/lib/guestCatalog';
import {verifiedArmSeller} from '@/lib/armMode';

// Etiqueta de la operación histórica. El cambio de cartera no modifica el documento.
function labelDigital(rows:RowDataPacket[]){
  const id=process.env.GUEST_ARM_SELLER_ID_V157;
  if(id&&/^[1-9][0-9]*$/.test(id))for(const item of rows){
    if(String(item.vendedor_id)===id){
      item.vendedor_nombre='Atención digital';
      delete item.vendedor_id;
    }
  }
}

export async function getArticulosPorSubcategoria(subcategoriaId: number, maxPrecioUsd?: number): Promise<Articulo[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const clubFilter = typeof maxPrecioUsd === 'number' ? ' AND a.precio_venta > 0 AND a.precio_venta < ?' : '';
    const queryParams = typeof maxPrecioUsd === 'number' ? [subcategoriaId, maxPrecioUsd] : [subcategoriaId];

    const [rows] = await connection.query(
      `SELECT a.codigo_interno, a.item_id, a.marca_id, a.modelo, a.code, 
              COALESCE(a.precio_venta, 0) as precio_venta, a.ubicacion, a.stock_actual,
              calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno) AS stock_real,
              i.nombre AS item_nombre,
              i.de_a_10,
              m.nombre AS marca_nombre,
              a.es_pesificado,
              COALESCE(a.precio_pesos, 0) as precio_pesos
      FROM articulos a
      JOIN items i ON a.item_id = i.id
      LEFT JOIN marcas m ON a.marca_id = m.id
      WHERE a.item_id = ?
        AND a.ubicacion <> 'SIN STOCK'
        ${clubFilter}
      HAVING stock_real > 0
      ORDER BY a.precio_venta ASC, a.modelo ASC`,
      queryParams
    );
    
    return rows as Articulo[];
  } catch (error) {
    console.error('Error en getArticulosPorSubcategoria:', error);
    throw error;
  } finally {
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error('🔴 Error al liberar conexión en getArticulosPorSubcategoria:', releaseError);
      }
    }
  }
}

export interface ItemAdmin {
  id: number;
  nombre: string;
  subcategoria_id: number;
  disponible: boolean | null;
  de_a_10: boolean | null;
  contenido_especial: boolean | null;
  subcategoria_nombre?: string;
  total_articulos?: number;
}

export async function getAllItems(): Promise<ItemAdmin[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const sql = `
      SELECT 
        i.id,
        i.nombre,
        i.subcategoria_id,
        i.disponible,
        i.de_a_10,
        COALESCE(id.contenido_especial, 0) AS contenido_especial,
        s.nombre AS subcategoria_nombre,
        COUNT(a.codigo_interno) AS total_articulos
      FROM items i
      LEFT JOIN subcategorias s ON i.subcategoria_id = s.id
      LEFT JOIN articulos a ON i.id = a.item_id
      LEFT JOIN item_detalle id ON i.id = id.item_id
      GROUP BY i.id, i.nombre, i.subcategoria_id, i.disponible, i.de_a_10, id.contenido_especial, s.nombre
      ORDER BY s.nombre ASC, i.nombre ASC
    `;

    const [rows] = await connection.query<RowDataPacket[]>(sql);
    
    // ✅ CONVERTIR VALORES DE MySQL A BOOLEAN
    const items = rows.map(row => ({
      ...row,
      // Convertir disponible: 1 -> true, 0 -> false, null -> false
      disponible: row.disponible === 1 ? true : row.disponible === 0 ? false : false,
      de_a_10: row.de_a_10 === 1 ? true : false,
      // Convertir contenido_especial: 1 -> true, 0 -> false
      contenido_especial: row.contenido_especial === 1 ? true : false
    })) as ItemAdmin[];

    // console.log('📊 Items cargados desde BD:', items.length);
    // console.log('🔍 Primeros 3 items disponibilidad:', items.slice(0, 3).map(i => ({
    //   id: i.id,
    //   nombre: i.nombre,
    //   disponible_raw: rows.find(r => r.id === i.id)?.disponible,
    //   disponible_converted: i.disponible
    // })));

    return items;
  } catch (error) {
    console.error('Error en getAllItems:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function updateItemDisponible(itemId: number, disponible: boolean | null): Promise<void> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const mysqlValue = disponible === true ? 1 : disponible === false ? 0 : null;
    
    const sql = `UPDATE items SET disponible = ? WHERE id = ?`;
    const [result] = await connection.query(sql, [mysqlValue, itemId]);
    
    // console.log(`✅ Item ${itemId} actualizado: disponible = ${disponible} (MySQL: ${mysqlValue})`);
    // console.log('📊 Resultado de la actualización:', result);
  } catch (error) {
    console.error('Error en updateItemDisponible:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function updateItemContenidoEspecial(itemId: number, contenidoEspecial: boolean): Promise<void> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const mysqlValue = contenidoEspecial ? 1 : 0;
    
    await connection.query(
      'UPDATE item_detalle SET contenido_especial = ? WHERE item_id = ?',
      [mysqlValue, itemId]
    );
    
  } catch (error) {
    console.error('Error en updateItemContenidoEspecial:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getSubcategorias(): Promise<{id: number, nombre: string}[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const sql = `SELECT id, nombre FROM subcategorias ORDER BY nombre ASC`;
    const [rows] = await connection.query<RowDataPacket[]>(sql);
    return rows as {id: number, nombre: string}[];
  } catch (error) {
    console.error('Error en getSubcategorias:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getPedidosByCliente(clienteId: number): Promise<Pedido[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const sql = `
      SELECT 
        p.*,
        u1.username AS armador_nombre,
        u2.username AS controlador_nombre,
        v.nombre AS vendedor_nombre,
        COALESCE(c.despachado, 0) AS consolidado_despachado
      FROM pedidos p
      LEFT JOIN usuarios u1 ON p.armador_id = u1.id
      LEFT JOIN usuarios u2 ON p.controlador_id = u2.id
      LEFT JOIN vendedores v ON p.vendedor_id = v.id
      LEFT JOIN consolidados c ON p.consolidado_id = c.id
      WHERE p.cliente_id = ?
      ORDER BY p.fecha_creacion DESC;
    `;

    const [rows] = await connection.query<RowDataPacket[]>(sql, [clienteId]);
    labelDigital(rows);
    return rows as Pedido[];
  } catch (error) {
    console.error('Error en getPedidosByCliente:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getArticulosDePedido(pedidoId: number): Promise<ArticuloPedido[]> {
  const sql = `
    SELECT 
      i.nombre AS item_nombre,
      a.modelo,
      pd.cantidad_solicitada as cantidad
    FROM pedidos_detalle pd
    JOIN articulos a ON pd.articulo_codigo_interno = a.codigo_interno
    JOIN items i ON a.item_id = i.id
    WHERE pd.pedido_id = ?
  `;
  
  const [rows] = await db.query<RowDataPacket[]>(sql, [pedidoId]);
  return rows as ArticuloPedido[];
}

export async function getCategorias(subcategoriaId: number, mostrarContenidoEspecial: boolean = false): Promise<categorias[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    // ✅ FILTRADO POR CONTENIDO ESPECIAL:
    // - Si mostrarContenidoEspecial = true: Muestra TODO (normales + especiales)
    // - Si mostrarContenidoEspecial = false: Solo muestra contenido_especial = 0 (normales)
    const mostrarEspecial = mostrarContenidoEspecial ? 1 : 0;
    
    // ✅ OPTIMIZADO: Incluimos foto_portada, fotos, descripcion y rango de precios
    // para que CategoriaCard no necesite hacer API calls individuales.
    // Se mantienen las stored functions calcular_stock_fisico/calcular_stock_comprometido
    // para cálculo preciso de stock.
    const [rows] = await connection.query(
      `SELECT i.*,
              COUNT(DISTINCT a.codigo_interno) AS modelosDisponibles,
              id.foto_portada,
              id.foto1_url,
              id.foto2_url,
              id.foto3_url,
              id.foto4_url,
              id.descripcion,
              MIN(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMinimo,
              MAX(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMaximo
       FROM items i
       INNER JOIN articulos a ON i.id = a.item_id
       LEFT JOIN item_detalle id ON i.id = id.item_id
       WHERE i.subcategoria_id = ? 
         AND i.disponible = 1 
         AND (calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno)) > 0
         AND (? = 1 OR COALESCE(id.contenido_especial, 0) = 0)
       GROUP BY i.id, i.nombre, i.subcategoria_id, i.disponible,
                id.foto_portada, id.foto1_url, id.foto2_url, id.foto3_url, id.foto4_url, id.descripcion
       ORDER BY modelosDisponibles DESC, i.nombre ASC`,
      [subcategoriaId, mostrarEspecial]
    );
    
    return rows as categorias[];
  } catch (error) {
    console.error('Error en getCategorias:', error);
    throw error;
  } finally {
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error('🔴 Error al liberar conexión en getCategorias:', releaseError);
      }
    }
  }
}

export async function getCategoriasClubSubDolar(mostrarContenidoEspecial: boolean = false): Promise<categorias[]> {
  let connection;
  try {
    connection = await db.getConnection();

    const mostrarEspecial = mostrarContenidoEspecial ? 1 : 0;

    const [rows] = await connection.query(
      `SELECT i.*,
              COUNT(DISTINCT a.codigo_interno) AS modelosDisponibles,
              id.foto_portada,
              id.foto1_url,
              id.foto2_url,
              id.foto3_url,
              id.foto4_url,
              id.descripcion,
              MIN(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMinimo,
              MAX(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMaximo
       FROM items i
       INNER JOIN articulos a ON i.id = a.item_id
       LEFT JOIN item_detalle id ON i.id = id.item_id
       WHERE i.club_sub_dolar = 1
         AND i.disponible = 1
         AND a.precio_venta > 0
         AND a.precio_venta < 1
         AND (calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno)) > 0
         AND (? = 1 OR COALESCE(id.contenido_especial, 0) = 0)
       GROUP BY i.id, i.nombre, i.subcategoria_id, i.disponible, i.club_sub_dolar,
                id.foto_portada, id.foto1_url, id.foto2_url, id.foto3_url, id.foto4_url, id.descripcion
       ORDER BY modelosDisponibles DESC, i.nombre ASC`,
      [mostrarEspecial]
    );

    return rows as categorias[];
  } catch (error) {
    console.error('Error en getCategoriasClubSubDolar:', error);
    throw error;
  } finally {
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error('🔴 Error al liberar conexión en getCategoriasClubSubDolar:', releaseError);
      }
    }
  }
}

export async function getDolar(): Promise<number> {
  const [rows]: any = await db.query(
    `SELECT valor 
     FROM cotizaciones 
     WHERE tipo = 'general'
     ORDER BY fecha_creacion DESC 
     LIMIT 1`
  );

  return parseInt(rows[0].valor);
}

export async function getDolarElectronica(): Promise<number> {
  const [rows]: any = await db.query(
    `SELECT valor 
     FROM cotizaciones 
     WHERE tipo = 'electronica'
     ORDER BY fecha_creacion DESC 
     LIMIT 1`
  );

  return parseInt(rows[0].valor);
}

export interface PedidoPreliminar {
  id?: number;
  vendedor_id: number;
  cliente_id: number;
  fecha_creacion?: string;
  estado?: 'borrador' | 'enviado' | 'cancelado';
  categoria_principal_id?: number;
  observaciones_generales?: string;
  vendedor_nombre?: string;
}

export interface ItemCarrito {
  codigo_interno: string;
  modelo: string;
  cantidad: number;
  precio: number;
  item_nombre?: string;
  sugerencia?: string;
}

export async function crearPedidoPreliminar(
  clienteId: number,
  itemsCarrito: any[],
  observaciones?: string,
  validateCart?: (connection: PoolConnection) => Promise<Omit<ItemCarrito,"modelo">[]>,
  receipt?: DraftReceipt
): Promise<number> {
  let connection;

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    if (receipt) {
      if (!validateCart) throw new Error('Falta validar la selección');
      const confirmed = await receipt.find(connection);
      if (confirmed !== null) {
        await connection.commit();
        return confirmed;
      }
    }
    if (validateCart) itemsCarrito = await validateCart(connection);
    // console.log('🟡 === CREANDO PEDIDO PRELIMINAR DE CLIENTE ===');
    // console.log('Cliente ID:', clienteId);
    // console.log('Items:', itemsCarrito.length);

    const [clienteData] = await connection.query(
      'SELECT vendedor_id FROM clientes WHERE id = ? FOR SHARE',
      [clienteId]
    );

    if ((clienteData as any[]).length === 0) {
      throw new Error('Cliente no encontrado');
    }

    const vendedorId = (clienteData as any[])[0].vendedor_id;
    // Evitar el alta de otro preliminar desde el carrito común o un enlace viejo.
    // El permiso lo construye el servidor y nunca proviene del cuerpo de la solicitud.
    if(receipt?.armTechnical || process.env.GUEST_ARM_TECHNICAL_V157==='1' ||
       process.env.GUEST_ARM_SELLER_ID_V157!==undefined){
      await requireGuestLab(connection);
      const [technical]=await connection.execute<RowDataPacket[]>(
        'SELECT vendedor_id FROM carrito_invitado_tecnico WHERE id=1 FOR SHARE');
      const reserved=technical.some(t=>Number(t.vendedor_id)===Number(vendedorId))||
        String(vendedorId)===process.env.GUEST_ARM_SELLER_ID_V157;
      if(receipt?.armTechnical){
        const seller=await verifiedArmSeller(connection);
        if(seller===null||seller!==vendedorId)throw Object.assign(new Error('ACCOUNT'),{code:'ACCOUNT'});
      }else if(reserved)throw Object.assign(new Error('ACCOUNT'),{code:'ACCOUNT'});
    }

    const [pedidoResult] = await connection.query(
      `INSERT INTO pedido_preliminar 
       (cliente_id, vendedor_id, prospecto_id, observaciones_generales) 
       VALUES (?, ?, NULL, ?)`,
      [clienteId, vendedorId, observaciones || 'Pedido desde carrito']
    );

    const pedidoPreliminarId = (pedidoResult as any).insertId;
    // console.log('🟢 Pedido preliminar creado con ID:', pedidoPreliminarId);
    // console.log('🟢 Cliente ID:', clienteId, '| Vendedor ID:', vendedorId, '| Prospecto ID: NULL');

    for (const item of itemsCarrito) {
      const [articuloExists] = await connection.query(
        'SELECT codigo_interno FROM articulos WHERE codigo_interno = ?',
        [item.codigo_interno]
      );

      if ((articuloExists as any).length === 0) {
        throw new Error(`Artículo con código ${item.codigo_interno} no encontrado`);
      }

      const [detalleResult] = await connection.query(
        `INSERT INTO pedido_preliminar_detalle 
         (pedido_preliminar_id, articulo_codigo_interno, cantidad_solicitada, precio_unitario) 
         VALUES (?, ?, ?, ?)`,
        [pedidoPreliminarId, item.codigo_interno, item.cantidad, item.precio]
      );

      const detalleId = (detalleResult as any).insertId;

      if (item.sugerencia && item.sugerencia.trim() !== '') {
        await connection.query(
          `INSERT INTO pedido_preliminar_detalle_sugerencias 
           (pedido_preliminar_detalle_id, sugerencia) 
           VALUES (?, ?)`,
          [detalleId, item.sugerencia.trim()]
        );
      }
    }

    if (receipt) await receipt.save(connection, pedidoPreliminarId, itemsCarrito);
    await connection.commit();
    //console.log('🟢 === PEDIDO DE CLIENTE CREADO EXITOSAMENTE ===');

    return pedidoPreliminarId;

  } catch (error) {
    console.error('🔴 Error creando pedido preliminar:', error);
    
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('🔴 Error en rollback:', rollbackError);
      }
    }
    
    throw error;
  } finally {
    if (connection) {
      try {
        connection.release();
      } catch (releaseError) {
        console.error('🔴 Error al liberar conexión:', releaseError);
      }
    }
  }
}

export async function getMarcasConStock(subcategoriaId: number): Promise<{id: number, nombre: string}[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const [rows] = await connection.query(
      `SELECT DISTINCT m.id, m.nombre 
       FROM marcas m
       INNER JOIN articulos a ON m.id = a.marca_id
       INNER JOIN items i ON a.item_id = i.id
       WHERE i.subcategoria_id = ? 
         AND i.disponible = 1 
         AND a.ubicacion <> 'SIN STOCK'
         AND (calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno)) > 0
       ORDER BY m.nombre ASC`,
      [subcategoriaId]
    );
    
    return rows as {id: number, nombre: string}[];
  } catch (error) {
    console.error('Error en getMarcasConStock:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getCategoriasPorMarca(subcategoriaId: number, marcaId: number, mostrarContenidoEspecial: boolean = false): Promise<categorias[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    // ✅ FILTRADO POR CONTENIDO ESPECIAL (igual que getCategorias)
    const mostrarEspecial = mostrarContenidoEspecial ? 1 : 0;
    
    // ✅ OPTIMIZADO: Incluimos foto_portada, fotos, descripcion y rango de precios.
    const [rows] = await connection.query(
      `SELECT i.*,
              COUNT(DISTINCT a.codigo_interno) AS modelosDisponibles,
              id.foto_portada,
              id.foto1_url,
              id.foto2_url,
              id.foto3_url,
              id.foto4_url,
              id.descripcion,
              MIN(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMinimo,
              MAX(CASE WHEN a.precio_venta > 0 THEN a.precio_venta ELSE NULL END) AS precioMaximo
       FROM items i
       INNER JOIN articulos a ON i.id = a.item_id
       INNER JOIN marcas m ON a.marca_id = m.id
       LEFT JOIN item_detalle id ON i.id = id.item_id
       WHERE i.subcategoria_id = ? 
         AND m.id = ?
         AND i.disponible = 1 
         AND (calcular_stock_fisico(a.codigo_interno) - calcular_stock_comprometido(a.codigo_interno)) > 0
         AND (? = 1 OR COALESCE(id.contenido_especial, 0) = 0)
       GROUP BY i.id, i.nombre, i.subcategoria_id, i.disponible,
                id.foto_portada, id.foto1_url, id.foto2_url, id.foto3_url, id.foto4_url, id.descripcion
       ORDER BY modelosDisponibles DESC, i.nombre ASC`,
      [subcategoriaId, marcaId, mostrarEspecial]
    );
    
    return rows as categorias[];
  } catch (error) {
    console.error('Error en getCategoriasPorMarca:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getPedidosPreliminaresByCliente(clienteId: number): Promise<PedidoPreliminar[]> {
  let connection;
  try {
    connection = await db.getConnection();
    
    const sql = `
      SELECT 
        pp.*,
        v.nombre AS vendedor_nombre
      FROM pedido_preliminar pp
      LEFT JOIN vendedores v ON pp.vendedor_id = v.id
      WHERE pp.cliente_id = ?
      ORDER BY pp.fecha_creacion DESC;
    `;

    const [rows] = await connection.query<RowDataPacket[]>(sql, [clienteId]);
    labelDigital(rows);
    return rows as PedidoPreliminar[];
  } catch (error) {
    console.error('Error en getPedidosPreliminaresByCliente:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

export async function getArticulosDePedidoPreliminar(pedidoPreliminarId: number): Promise<ArticuloPedido[]> {
  const sql = `
    SELECT 
      i.nombre AS item_nombre,
      a.modelo,
      ppd.cantidad_solicitada as cantidad,
      ppd.precio_unitario,
      a.codigo_interno,
      ppds.sugerencia
    FROM pedido_preliminar_detalle ppd
    JOIN articulos a ON ppd.articulo_codigo_interno = a.codigo_interno
    JOIN items i ON a.item_id = i.id
    LEFT JOIN pedido_preliminar_detalle_sugerencias ppds ON ppd.id = ppds.pedido_preliminar_detalle_id
    WHERE ppd.pedido_preliminar_id = ?
  `;
  
  const [rows] = await db.query<RowDataPacket[]>(sql, [pedidoPreliminarId]);
  return rows as ArticuloPedido[];
}

export async function getSugerenciasPorDetalle(detalleId: number): Promise<string[]> {
  const sql = `
    SELECT sugerencia
    FROM pedido_preliminar_detalle_sugerencias
    WHERE pedido_preliminar_detalle_id = ?
    ORDER BY fecha_creacion ASC
  `;
  
  const [rows] = await db.query<RowDataPacket[]>(sql, [detalleId]);
  return rows.map((row: any) => row.sugerencia);
}

export async function agregarSugerenciaADetalle(detalleId: number, sugerencia: string): Promise<void> {
  if (!sugerencia || sugerencia.trim() === '') {
    throw new Error('La sugerencia no puede estar vacía');
  }

  const connection = await db.getConnection();
  
  try {
    await connection.query(
      `INSERT INTO pedido_preliminar_detalle_sugerencias 
       (pedido_preliminar_detalle_id, sugerencia) 
       VALUES (?, ?)`,
      [detalleId, sugerencia.trim()]
    );
  } finally {
    connection.release();
  }
}
