import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { buildFinanzas } from '../utils/finanzas.js';
import { calculateSupplierShipping } from '../utils/shipping.js';

// Pedidos anteriores al control financiero: calcula su ganancia con el COSTO ACTUAL de cada producto (estimación).
// Por seguridad es una simulación; para guardar usa:  npm run backfill:finanzas -- --apply
// Los pedidos cuyos productos no tienen costo del proveedor se dejan "sin costos" (hay que registrarlos a mano).
const apply = process.argv.includes('--apply');
await connectDB();

const orders = await Order.find({ 'finanzas.costosCapturados': { $ne: true } });
const ids = [...new Set(orders.flatMap((o) => o.items.map((i) => String(i.product))))];
const products = new Map((await Product.find({ _id: { $in: ids } })).map((p) => [String(p._id), p]));

let listos = 0;
let sinCostos = 0;
for (const o of orders) {
  const lines = o.items.map((item) => ({ item, qty: item.qty, product: products.get(String(item.product)) }));
  if (lines.some((l) => !l.product || !(l.product.supplier?.cost > 0))) {
    sinCostos++;
    continue;
  }
  if (apply) {
    lines.forEach((l) => {
      if (!l.item.unitCost) l.item.unitCost = l.product.supplier.cost;
    });
    o.finanzas = buildFinanzas({
      total: o.total, shippingCost: o.shippingCost,
      costoProveedor: lines.reduce((a, l) => a + l.product.supplier.cost * l.qty, 0),
      costoEnvioProveedor: calculateSupplierShipping(lines),
      captured: true, origen: 'retroactivo',
    });
    await o.save();
  }
  listos++;
}

console.log(`${apply ? 'Actualizados' : 'Se actualizarían'}: ${listos} pedidos · Sin costos (registrar a mano): ${sinCostos}`);
if (!apply) console.log('Para guardar los cambios: npm run backfill:finanzas -- --apply');
await mongoose.disconnect();
