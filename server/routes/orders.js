import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Order, { ORDER_STATUSES } from '../models/Order.js';
import { authOptional, requirePerm } from '../middleware/auth.js';
import { can, canSetStatus } from '../utils/rbac.js';
import { buildFinanzas } from '../utils/finanzas.js';
import { dateOrNull, oneOf, str as vstr } from '../utils/validate.js';
import { createOrder, quoteCart, releaseOrderStock } from '../services/orderService.js';
import { grantCashback } from '../services/walletService.js';
import { httpError } from '../utils/httpError.js';
import { buildNotifyUrl } from '../utils/whatsapp.js';

const router = Router();
const str = (v, max) => String(v ?? '').trim().slice(0, max);

const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { message: 'Demasiados pedidos desde esta conexión, intenta más tarde' },
});

const TRANSITIONS = {
  'Pendiente': ['Confirmado por WhatsApp', 'Cancelado'],
  'Confirmado por WhatsApp': ['Preparando', 'Enviado', 'Cancelado'],
  'Preparando': ['Enviado', 'Cancelado'],
  'Enviado': ['Entregado', 'Cancelado'],
  'Entregado': [],
  'Cancelado': [],
};

// Respuesta admin: la orden + link para notificar al cliente por WhatsApp (con /rastreo precargado)
// nextStatuses: solo los estados que el rol de quien consulta puede aplicar
const withNotify = (o, role = 'admin') => {
  const out = {
    ...o.toObject(), notifyUrl: buildNotifyUrl(o),
    nextStatuses: (TRANSITIONS[o.status] || []).filter((s) => canSetStatus(role, s)),
  };
  if (!can(role, 'finance:view')) {
    // costos y ganancias: solo para quien tenga permiso de finanzas
    delete out.finanzas;
    delete out.liquidacion;
    out.items = out.items.map(({ unitCost, ...rest }) => rest);
  }
  return out;
};

const money = (v, field) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw httpError(400, `${field} inválido`);
  return Math.round((n + Number.EPSILON) * 100) / 100;
};
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// Cotización del carrito: totales, bloques de pago (split), barra de envío gratis y saldo
router.post('/quote', authOptional, async (req, res) => {
  res.json(await quoteCart(req.body, req.dbUser));
});

// Crear pedido (invitado o con sesión). Devuelve el link de WhatsApp para redirigir.
router.post('/', orderLimiter, authOptional, async (req, res) => {
  res.status(201).json(await createOrder(req.body, req.dbUser));
});

// (Compatibilidad) seguimiento por código + token. El nuevo rastreo está en /api/tracking.
router.get('/track/:code', async (req, res) => {
  const order = await Order.findOne({
    code: String(req.params.code).toUpperCase(),
    trackingToken: String(req.query.t || ''),
  }).select('code status statusHistory items total subtotal discount shippingCost paymentMethod createdAt address.departamento address.municipio');
  if (!order) throw httpError(404, 'Pedido no encontrado');
  res.json(order);
});

// ---------- Admin ----------
router.get('/', requirePerm('orders:read'), async (req, res) => {
  const { status, q } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, parseInt(req.query.limit) || 30);

  const filter = {};
  if (status && ORDER_STATUSES.includes(status)) filter.status = status;
  // Filtro por liquidación (solo con permiso de finanzas):
  //  pendiente = enviados/entregados cuyo cobro aún no se confirma · recibida = ganancia ya confirmada
  if (can(req.staff.role, 'finance:view') && req.query.liq === 'pendiente') {
    filter.status = { $in: ['Enviado', 'Entregado'] };
    filter['liquidacion.estado'] = { $ne: 'recibida' };
  } else if (can(req.staff.role, 'finance:view') && req.query.liq === 'recibida') {
    filter['liquidacion.estado'] = 'recibida';
  }
  if (q) {
    const s = String(q).trim();
    filter.$or = [
      { code: s.toUpperCase() },
      { groupCode: s.toUpperCase() },
      { 'customer.phoneNorm': s.replace(/\D/g, '').slice(-8) },
      { 'customer.name': new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    ];
  }

  const [items, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ items: items.map((o) => withNotify(o, req.staff.role)), total, page, pages: Math.ceil(total / limit) });
});

// Resumen financiero (no cuenta pedidos cancelados)
router.get('/finanzas/resumen', requirePerm('finance:view'), async (_req, res) => {
  const ganancia = { $ifNull: ['$finanzas.gananciaNetaEstimada', 0] };
  const [r] = await Order.aggregate([
    { $match: { status: { $ne: 'Cancelado' } } },
    {
      $facet: {
        recibida: [
          { $match: { 'liquidacion.estado': 'recibida' } },
          { $group: { _id: null, monto: { $sum: { $ifNull: ['$liquidacion.montoRecibido', 0] } }, pedidos: { $sum: 1 } } },
        ],
        pendiente: [
          { $match: { status: { $in: ['Enviado', 'Entregado'] }, 'liquidacion.estado': { $ne: 'recibida' } } },
          {
            $group: {
              _id: null, monto: { $sum: ganancia }, pedidos: { $sum: 1 }, ventas: { $sum: '$total' },
              sinCostos: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$finanzas.costosCapturados', false] }, true] }, 0, 1] } },
            },
          },
        ],
      },
    },
  ]);
  const rec = r.recibida[0] || {};
  const pen = r.pendiente[0] || {};
  res.json({
    recibida: { monto: r2(rec.monto || 0), pedidos: rec.pedidos || 0 },
    pendiente: { monto: r2(pen.monto || 0), pedidos: pen.pedidos || 0, ventas: r2(pen.ventas || 0), sinCostos: pen.sinCostos || 0 },
  });
});

router.get('/:id', requirePerm('orders:read'), async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Pedido no encontrado');
  res.json(withNotify(order, req.staff.role));
});

// Cambiar estado (+ nota, transportista y guía opcionales)
router.patch('/:id/status', requirePerm('orders:status'), async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Pedido no encontrado');

  const { status } = req.body;
  if (!canSetStatus(req.staff.role, status)) throw httpError(403, `Tu rol no puede cambiar un pedido a "${status}"`);
  if (!TRANSITIONS[order.status]?.includes(status))
    throw httpError(400, `No se puede pasar de "${order.status}" a "${status}"`);

  const entry = { status, note: str(req.body.note, 300), carrier: str(req.body.carrier, 60), guide: str(req.body.guide, 80) };

  if (status === 'Cancelado') await releaseOrderStock(order);
  if (status === 'Entregado') await grantCashback(order); // 5% (configurable) al saldo, o "reclamable" si fue invitado

  if (entry.carrier || entry.guide) {
    order.shipment = { carrier: entry.carrier || order.shipment?.carrier, guide: entry.guide || order.shipment?.guide };
  }
  order.status = status;
  order.statusHistory.push(entry);
  await order.save();
  res.json(withNotify(order, req.staff.role));
});

// Agregar nota / guía sin cambiar el estado (ej. la guía llega después de marcar "Enviado")
router.patch('/:id/note', requirePerm('orders:note'), async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Pedido no encontrado');

  const entry = { status: order.status, note: str(req.body.note, 300), carrier: str(req.body.carrier, 60), guide: str(req.body.guide, 80) };
  if (!entry.note && !entry.carrier && !entry.guide) throw httpError(400, 'Escribe una nota, transportista o guía');

  if (entry.carrier || entry.guide) {
    order.shipment = { carrier: entry.carrier || order.shipment?.carrier, guide: entry.guide || order.shipment?.guide };
  }
  order.statusHistory.push(entry);
  await order.save();
  res.json(withNotify(order, req.staff.role));
});

// Confirmar (o revertir) que RECIBIMOS la ganancia de un pedido entregado. Solo Administrador.
// La auditoría queda en liquidacion.historial (interno): nunca se mezcla con statusHistory, que ve el cliente.
router.patch('/:id/liquidacion', requirePerm('finance:manage'), async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Pedido no encontrado');

  const b = req.body || {};
  const accion = oneOf(b.accion, ['confirmar', 'revertir'], 'La acción');
  const por = req.staff.name || 'Administrador';
  const L = order.liquidacion;

  if (accion === 'confirmar') {
    if (order.status !== 'Entregado') throw httpError(400, 'Solo puedes confirmar la ganancia de un pedido ENTREGADO');
    if (L.estado === 'recibida') throw httpError(409, 'La ganancia de este pedido ya fue confirmada');

    const sinMonto = b.montoRecibido === undefined || b.montoRecibido === '' || b.montoRecibido === null;
    if (sinMonto && !order.finanzas.costosCapturados) {
      throw httpError(400, 'Este pedido no tiene costos registrados: escribe el monto recibido o registra los costos primero');
    }
    const monto = sinMonto ? order.finanzas.gananciaNetaEstimada : money(b.montoRecibido, 'El monto recibido');
    const fecha = dateOrNull(b.fecha, 'La fecha') || new Date();
    if (fecha.getTime() > Date.now() + 86_400_000) throw httpError(400, 'La fecha no puede ser futura');
    const referencia = vstr(b.referencia, { field: 'La referencia', max: 120 });
    const nota = vstr(b.nota, { field: 'La nota', max: 300 });

    L.estado = 'recibida';
    L.fechaConfirmacion = fecha;
    L.registradoEn = new Date();
    L.montoRecibido = monto;
    L.referencia = referencia;
    L.nota = nota;
    L.confirmadoPor = por;
    L.historial.push({ accion: 'confirmada', por, monto, nota: [referencia, nota].filter(Boolean).join(' · ') });
  } else {
    if (L.estado !== 'recibida') throw httpError(400, 'Este pedido no tiene una ganancia confirmada');
    const motivo = vstr(b.nota, { field: 'El motivo', min: 3, max: 300 });
    L.historial.push({ accion: 'revertida', por, monto: L.montoRecibido, nota: motivo });
    L.estado = 'pendiente';
    L.montoRecibido = 0;
    L.fechaConfirmacion = undefined;
    L.registradoEn = undefined;
    L.referencia = undefined;
    L.nota = undefined;
    L.confirmadoPor = undefined;
  }

  await order.save();
  res.json(withNotify(order, req.staff.role));
});

// Registrar/corregir los costos reales de un pedido (producto y envío del proveedor) y recalcular la ganancia estimada
router.patch('/:id/finanzas', requirePerm('finance:manage'), async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Pedido no encontrado');

  const costoProveedor = money(req.body?.costoProveedor, 'El costo del producto');
  const costoEnvioProveedor = money(req.body?.costoEnvioProveedor ?? 0, 'El costo de envío del proveedor');

  order.finanzas = buildFinanzas({
    total: order.total, shippingCost: order.shippingCost, costoProveedor, costoEnvioProveedor, captured: true, origen: 'manual',
  });
  order.liquidacion.historial.push({
    accion: 'costos', por: req.staff.name || 'Administrador', nota: `Costos: producto L ${costoProveedor.toFixed(2)} · envío proveedor L ${costoEnvioProveedor.toFixed(2)}`,
  });
  await order.save();
  res.json(withNotify(order, req.staff.role));
});

export default router;
