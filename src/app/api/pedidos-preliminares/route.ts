// /api/pedidos-preliminares (en el CARRITO)
import { NextRequest, NextResponse } from 'next/server';
import { crearPedidoPreliminar } from '@/data/data';
import { requireAuth, validateId } from '@/lib/auth';
import { getActivePromotion } from '@/lib/promotions';
import { db } from '@/data/mysql';
import { pilotConfig } from '@/lib/cartPilot';
import { checkoutDraft, createDraftReceipt, DraftConflict } from '@/lib/cartCheckout';
import { createCartReader } from '@/lib/cartStore';
import { resolveCartDraft } from '@/lib/resolveCartDraft';

export async function POST(request: NextRequest) {
  // 🔒 PROTECCIÓN: Verificar autenticación
  const authResult = requireAuth(request);
  if (authResult instanceof Response) return authResult;
  
  const { user } = authResult;

  try {
    const body = await request.json();
    const { clienteId, itemsCarrito, observaciones } = body;

    // Validar que el clienteId pertenece al usuario autenticado
    const validClienteId = validateId(clienteId);
    if (!validClienteId || validClienteId !== user.id) {
      console.warn('🚨 INTENTO DE CREAR PEDIDO PARA OTRO USUARIO:', {
        intentedClienteId: clienteId,
        authenticatedUserId: user.id,
        userName: `${user.nombre} ${user.apellido}`
      });
      return NextResponse.json(
        { error: 'No autorizado - ID de cliente inválido' },
        { status: 403 }
      );
    }

    if (!itemsCarrito || itemsCarrito.length === 0) {
      return NextResponse.json(
        { error: 'Faltan datos requeridos' },
        { status: 400 }
      );
    }

    //console.log('Creando pedido preliminar:', {
      //clienteId,
      //itemsCount: itemsCarrito.length
    //});

    const linked = Object.hasOwn(body,'cartDraftId');
    const config = linked ? pilotConfig(process.env) : null;
    if (linked && (!config?.allowCheckout || !config.allowed.has(user.id) ||
          request.headers.get('origin') !== config.origin || request.cookies.has('prospecto_token'))) {
      return NextResponse.json({error:'Esta propuesta permite sólo revisión.'},{status:409});
    }
    const receipt = config
      ? createDraftReceipt(config, user.id, body.cartDraftId, itemsCarrito, createCartReader)
      : undefined;
    const pedidoPreliminarId = await crearPedidoPreliminar(
      clienteId, itemsCarrito,
      linked ? 'Pedido desde selección de WhatsApp' : observaciones,
      config ? cx => checkoutDraft(cx,createCartReader(cx),resolveCartDraft,config,
        user.id,body.cartDraftId,itemsCarrito) : undefined,
      receipt
    );
    if (receipt?.repeated) {
      return NextResponse.json({
        success: true, pedidoPreliminarId, alreadyConfirmed: true,
        message: 'Este pedido ya estaba confirmado.'
      }, {headers:{'Cache-Control':'private, no-store'}});
    }

    let promocionPedidosCount: number | null = null;
    // El pedido ya está confirmado. El contador no debe producir un falso error de compra.
    try {
      const promoActiva = await getActivePromotion();
      if (promoActiva) {
        await db.query(
          `UPDATE clientes_auth
           SET promocion_pedidos_count = LEAST(promocion_pedidos_count + 1, ?)
           WHERE cliente_id = ?`,
          [promoActiva.max_pedidos_por_cliente, clienteId]
        );

        const [countRows]: any = await db.query(
          'SELECT promocion_pedidos_count FROM clientes_auth WHERE cliente_id = ?',
          [clienteId]
        );

        if (countRows.length > 0) {
          promocionPedidosCount = countRows[0].promocion_pedidos_count;
        }
      }
    } catch {
      console.warn('No se pudo actualizar el contador de promociones del pedido creado.');
    }

    return NextResponse.json({ 
      success: true, 
      pedidoPreliminarId,
      message: 'Pedido preliminar creado exitosamente',
      promocionPedidosCount
    });

} catch (error) {
  if (error instanceof DraftConflict) {
    return NextResponse.json({error:error.message},{status:409});
  }
  console.error('❌ Error creating pedido preliminar:', error);
  
  let errorMessage = 'Error al crear el pedido preliminar';
  
  if (error instanceof Error) {
    if (error.message.includes('timeout')) {
      errorMessage = 'Tiempo de espera agotado. El servidor está saturado.';
    } else if (error.message.includes('Too many connections')) {
      errorMessage = 'Base de datos saturada. Intenta en unos minutos.';
    } else if (error.message.includes('Cliente no encontrado')) {
      errorMessage = 'Tu cuenta no fue encontrada. Contacta al administrador.';
    } else if (error.message.includes('no encontrado')) {
      errorMessage = 'Algunos productos ya no están disponibles.';
    }
  }
  
  return NextResponse.json(
    { error: errorMessage },
    { status: 500 }
  );
}
}