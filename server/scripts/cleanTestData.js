import 'dotenv/config';
import readline from 'node:readline/promises';
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Review from '../models/Review.js';
import Coupon from '../models/Coupon.js';
import WalletTx from '../models/WalletTx.js';
import Counter from '../models/Counter.js';
import Banner from '../models/Banner.js';
import Popup from '../models/Popup.js';
import Media from '../models/Media.js';
import Category from '../models/Category.js';
import User from '../models/User.js';

// Limpia los datos de PRUEBA para empezar con productos reales.
//   Simulación (no borra nada):  npm run clean:test
//   Borrar de verdad:            npm run clean:test -- --apply
// Siempre limpia: productos, pedidos, reseñas, cupones y movimientos de saldo (y reinicia los códigos HN-1001…).
// Opcionales: --banners  --popups  --media  --categorias  --clientes
// NUNCA toca: usuarios del equipo (Staff), configuración del sitio, ni cuentas de administrador.
const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');

const targets = [
  ['productos', Product, {}],
  ['pedidos', Order, {}],
  ['reseñas', Review, {}],
  ['cupones', Coupon, {}],
  ['movimientos de saldo', WalletTx, {}],
];
if (args.has('--banners')) targets.push(['banners', Banner, {}]);
if (args.has('--popups')) targets.push(['popups', Popup, {}]);
if (args.has('--media')) targets.push(['imágenes subidas', Media, {}]);
if (args.has('--categorias')) targets.push(['categorías', Category, {}]);
if (args.has('--clientes')) targets.push(['clientes (cuentas de Google que no son admin)', User, { role: 'customer' }]);

await connectDB();
const dbName = mongoose.connection.name;
console.log(`\nBase de datos: "${dbName}"\n`);

for (const [label, Model, filter] of targets) {
  console.log(`  ${label.padEnd(46)} ${await Model.countDocuments(filter)}`);
}
console.log('\n  Se conservan: equipo (Staff), configuración del sitio y cuentas de administrador.');

if (!apply) {
  console.log('\nSIMULACIÓN: no se borró nada. Para borrar de verdad agrega:  -- --apply\n');
  await mongoose.disconnect();
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = await rl.question(`\nEsto BORRA lo listado y no se puede deshacer. Escribe el nombre de la base de datos (${dbName}) para confirmar: `);
rl.close();
if (answer.trim() !== dbName) {
  console.log('\nNo coincide: se canceló, no se borró nada.\n');
  await mongoose.disconnect();
  process.exit(1);
}

for (const [label, Model, filter] of targets) {
  const r = await Model.deleteMany(filter);
  console.log(`  borrados ${String(r.deletedCount).padStart(5)}  ${label}`);
}
if (targets.some(([label]) => label === 'pedidos')) {
  await Counter.deleteOne({ _id: 'order' }); // el próximo pedido real será HN-1001
  console.log('  contador de pedidos reiniciado (próximo: HN-1001)');
}
if (!args.has('--clientes')) {
  const r = await User.updateMany({}, { $set: { walletBalance: 0 } }); // saldos de prueba a cero
  console.log(`  saldos de ${r.modifiedCount} cuentas puestos en 0`);
}

console.log('\nListo.\n');
await mongoose.disconnect();