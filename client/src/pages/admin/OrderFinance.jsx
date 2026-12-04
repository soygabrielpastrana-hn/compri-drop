import { useEffect, useState } from 'react';
import { BadgeCheck, CircleDollarSign, Hourglass } from 'lucide-react';
import { api } from '../../lib/api.js';
import { money } from '../../lib/format.js';
import { Notice } from '../../components/Spinner.jsx';

const day = (d) => new Date(d).toLocaleDateString('es-HN', { dateStyle: 'medium' });
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Tegucigalpa' });
const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600';

// Insignia en la fila del pedido: solo para pedidos en ruta o entregados
export function LiqBadge({ order }) {
  if (!order.liquidacion || !['Enviado', 'Entregado'].includes(order.status)) return null;
  const done = order.liquidacion.estado === 'recibida';
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${done ? 'bg-green-100 text-green-700' : 'bg-accent-100 text-accent-800'}`}>
      {done ? 'Ganancia recibida' : 'Pendiente de confirmar cobro'}
    </span>
  );
}

// Tarjetas del resumen financiero (arriba de Pedidos)
export function FinanceSummary({ guard, tick }) {
  const [s, setS] = useState(null);

  useEffect(() => {
    guard(api.admin.financeSummary()).then(setS).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);

  if (!s) return null;
  const { recibida, pendiente } = s;
  const total = recibida.pedidos + pendiente.pedidos;
  const pct = total ? Math.round((recibida.pedidos / total) * 100) : 0;

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="flex items-center gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-green-100 text-green-700"><CircleDollarSign size={24} /></span>
        <div className="min-w-0">
          <p className="text-sm text-slate-500">Ganancia ya recibida</p>
          <p className="truncate text-2xl font-extrabold text-green-700">{money(recibida.monto)}</p>
          <p className="text-xs text-slate-400">{recibida.pedidos} pedido{recibida.pedidos === 1 ? '' : 's'} con cobro confirmado</p>
        </div>
      </div>

      <div className="flex items-center gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-accent-100 text-accent-700"><Hourglass size={24} /></span>
        <div className="min-w-0">
          <p className="text-sm text-slate-500">Ganancia pendiente por liquidar</p>
          <p className="truncate text-2xl font-extrabold text-brand-800">{money(pendiente.monto)}</p>
          <p className="text-xs text-slate-400">{pendiente.pedidos} pedido{pendiente.pedidos === 1 ? '' : 's'} entregados o en ruta · ventas {money(pendiente.ventas)}</p>
          {pendiente.sinCostos > 0 && <p className="text-xs font-medium text-amber-600">{pendiente.sinCostos} sin costos: su ganancia no está contada</p>}
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/70">
        <p className="flex items-center gap-2 text-sm text-slate-500"><BadgeCheck size={16} /> Cobros confirmados vs. pendientes</p>
        <p className="mt-1 text-2xl font-extrabold text-slate-900">
          {recibida.pedidos} <span className="text-base font-medium text-slate-400">de {total}</span>
        </p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-accent-100">
          <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-400">{recibida.pedidos} confirmados · {pendiente.pedidos} pendientes de confirmar</p>
      </div>
    </div>
  );
}

// Panel dentro de cada pedido: desglose, costos y confirmación de la ganancia recibida
export function FinancePanel({ order, guard, onUpdated }) {
  const f = order.finanzas;
  const l = order.liquidacion;
  const [costs, setCosts] = useState({ costoProveedor: f.costoProveedor || '', costoEnvioProveedor: f.costoEnvioProveedor || '' });
  const [conf, setConf] = useState({ fecha: today(), montoRecibido: '', referencia: '', nota: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      onUpdated(await guard(fn()));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const saveCosts = () =>
    run(() => api.admin.setFinanzas(order._id, { costoProveedor: Number(costs.costoProveedor) || 0, costoEnvioProveedor: Number(costs.costoEnvioProveedor) || 0 }));

  const confirm = () =>
    run(() =>
      api.admin.setLiquidacion(order._id, {
        accion: 'confirmar',
        fecha: conf.fecha || undefined,
        montoRecibido: conf.montoRecibido === '' ? undefined : Number(conf.montoRecibido),
        referencia: conf.referencia,
        nota: conf.nota,
      })
    );

  const revert = () => {
    const nota = window.prompt('Motivo para revertir la confirmación (queda registrado):');
    if (nota && nota.trim().length >= 3) run(() => api.admin.setLiquidacion(order._id, { accion: 'revertir', nota }));
  };

  const profit = f.gananciaNetaEstimada;
  const row = (label, value, strong) => (
    <div className={`flex justify-between gap-3 ${strong ? 'border-t border-slate-200 pt-2 text-base font-bold' : ''}`}>
      <span className="text-slate-600">{label}</span>
      <span className={strong ? 'text-slate-900' : 'font-medium text-slate-800'}>{value}</span>
    </div>
  );

  return (
    <div className="space-y-4 rounded-xl border border-brand-100 bg-brand-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-brand-800">Finanzas del pedido</p>
        <LiqBadge order={order} />
      </div>

      <div className="space-y-1.5 text-sm">
        {row('Ingreso total (lo que paga el cliente)', money(order.total))}
        {row(
          'Envío al cliente',
          f.envioIncluidoEnPrecio ? 'Incluido en el precio (L 0.00 cobrado aparte)' : `${money(f.costoEnvioCobradoCliente)} cobrado aparte`
        )}
        {row('Costo del producto (proveedor)', f.costosCapturados ? `− ${money(f.costoProveedor)}` : '—')}
        {row('Costo de envío del proveedor', f.costosCapturados ? `− ${money(f.costoEnvioProveedor)}` : '—')}
        {row(
          'Ganancia neta estimada',
          profit === null ? 'Sin costos registrados' : <span className={profit < 0 ? 'text-red-600' : 'text-green-700'}>{money(profit)}</span>,
          true
        )}
      </div>

      {!f.costosCapturados && (
        <Notice tone="amber">Este pedido no tiene costos (es anterior al control financiero o el producto no tiene costo de proveedor). Regístralos para calcular la ganancia.</Notice>
      )}

      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="text-xs text-slate-500">Costo del producto (L)
          <input type="number" min="0" step="0.01" className={input} value={costs.costoProveedor} onChange={(e) => setCosts({ ...costs, costoProveedor: e.target.value })} />
        </label>
        <label className="text-xs text-slate-500">Costo de envío del proveedor (L)
          <input type="number" min="0" step="0.01" className={input} value={costs.costoEnvioProveedor} onChange={(e) => setCosts({ ...costs, costoEnvioProveedor: e.target.value })} />
        </label>
        <button type="button" disabled={busy} onClick={saveCosts} className="self-end rounded-lg bg-white px-4 py-2 text-sm font-medium ring-1 ring-slate-300 disabled:opacity-50">
          {f.costosCapturados ? 'Actualizar costos' : 'Registrar costos'}
        </button>
      </div>

      {/* Liquidación */}
      {l.estado === 'recibida' ? (
        <div className="space-y-2 rounded-xl bg-green-50 p-3 text-sm text-green-900">
          <p className="font-semibold">✓ Ganancia recibida: {money(l.montoRecibido)}</p>
          <p>Fecha: {day(l.fechaConfirmacion)}{l.referencia && <> · Ref: <b>{l.referencia}</b></>}{l.confirmadoPor && <> · Registró: {l.confirmadoPor}</>}</p>
          {l.nota && <p>Nota: {l.nota}</p>}
          <button type="button" disabled={busy} onClick={revert} className="text-xs font-medium text-red-700 underline disabled:opacity-50">Revertir confirmación</button>
        </div>
      ) : order.status === 'Entregado' ? (
        <div className="space-y-3 rounded-xl bg-white p-3 ring-1 ring-accent-200">
          <p className="text-sm font-semibold text-slate-900">Confirmar que recibiste la ganancia</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-slate-500">Fecha en que la recibiste
              <input type="date" className={input} value={conf.fecha} max={today()} onChange={(e) => setConf({ ...conf, fecha: e.target.value })} />
            </label>
            <label className="text-xs text-slate-500">Monto recibido (L){f.costosCapturados && ` · vacío = ${money(profit)}`}
              <input type="number" min="0" step="0.01" className={input} value={conf.montoRecibido} placeholder={f.costosCapturados ? String(profit) : 'Obligatorio'} onChange={(e) => setConf({ ...conf, montoRecibido: e.target.value })} />
            </label>
            <label className="text-xs text-slate-500">Referencia (transferencia o liquidación)
              <input className={input} maxLength={120} value={conf.referencia} onChange={(e) => setConf({ ...conf, referencia: e.target.value })} />
            </label>
            <label className="text-xs text-slate-500">Nota (opcional)
              <input className={input} maxLength={300} value={conf.nota} onChange={(e) => setConf({ ...conf, nota: e.target.value })} />
            </label>
          </div>
          <button
            type="button"
            disabled={busy || (!f.costosCapturados && conf.montoRecibido === '')}
            onClick={confirm}
            className="rounded-xl bg-green-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
          >
            {busy ? 'Guardando…' : 'Confirmar ganancia recibida'}
          </button>
        </div>
      ) : order.status !== 'Cancelado' ? (
        <p className="text-xs text-slate-500">Podrás confirmar la ganancia cuando el pedido esté <b>Entregado</b> (el cliente ya pagó y el proveedor te liquida).</p>
      ) : null}

      {error && <Notice>{error}</Notice>}

      {l.historial?.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">Historial financiero</summary>
          <ul className="mt-1 space-y-0.5">
            {l.historial.map((h, i) => (
              <li key={i}>{new Date(h.at).toLocaleString('es-HN')} — <b>{h.accion}</b>{h.monto ? ` · ${money(h.monto)}` : ''}{h.por ? ` · ${h.por}` : ''}{h.nota ? ` (${h.nota})` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
