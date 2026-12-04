// Cálculo financiero de un pedido (lógica pura, sin base de datos).
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

// total              = lo que paga el cliente (productos - descuento - saldo + envío cobrado)
// shippingCost       = envío que se le cobró al cliente (0 = "envío gratis": su costo va dentro del precio)
// costoProveedor     = costo real de los productos
// costoEnvioProveedor= costo real de envío/logística del proveedor
// captured           = false si no se conocen los costos (pedidos anteriores o productos sin costo): no se inventa ganancia
export function buildFinanzas({ total, shippingCost = 0, costoProveedor = 0, costoEnvioProveedor = 0, captured = true, origen = 'automatico' }) {
  const cobrado = round2(shippingCost);
  return {
    envioIncluidoEnPrecio: cobrado === 0,
    costoEnvioCobradoCliente: cobrado,
    costoProveedor: round2(costoProveedor),
    costoEnvioProveedor: round2(costoEnvioProveedor),
    ingresoTotal: round2(total),
    gananciaNetaEstimada: captured ? round2(total - costoProveedor - costoEnvioProveedor) : null,
    costosCapturados: Boolean(captured),
    origenCostos: captured ? origen : '',
  };
}
