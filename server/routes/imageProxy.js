import net from 'net';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import Product from '../models/Product.js';
import { httpError } from '../utils/httpError.js';

// Sirve fotos de productos (que están en otros sitios) con CORS habilitado para que el navegador pueda
// dibujarlas en un canvas al generar la imagen de compartir. Seguridad:
//  - solo URLs https que YA estén guardadas en un producto (no es un proxy abierto)
//  - bloquea localhost y redes privadas, limita tamaño y tiempo, valida cada redirección
const router = Router();
const limiter = rateLimit({ windowMs: 60_000, limit: 60, message: { message: 'Demasiadas solicitudes de imagen' } });
const MAX_BYTES = 6 * 1024 * 1024;

function blockedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  const kind = net.isIP(h);
  if (kind === 6) return true;
  if (kind === 4) {
    const [a, b] = h.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return false;
}

async function fetchImage(startUrl) {
  let url = startUrl;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || blockedHost(u.hostname)) throw httpError(400, 'URL de imagen no permitida');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const r = await fetch(u, { redirect: 'manual', signal: ctrl.signal, headers: { 'User-Agent': 'CompriImageProxy/1.0', Accept: 'image/*' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
        url = new URL(r.headers.get('location'), u).toString(); // se revalida en la siguiente vuelta
        continue;
      }
      if (!r.ok) throw httpError(502, 'La imagen no está disponible');

      const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) throw httpError(415, 'El enlace no es una imagen compatible');
      if (Number(r.headers.get('content-length') || 0) > MAX_BYTES) throw httpError(413, 'La imagen es demasiado pesada');

      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BYTES) throw httpError(413, 'La imagen es demasiado pesada');
      return { buf, type };
    } catch (err) {
      if (err.status) throw err;
      throw httpError(502, 'No se pudo descargar la imagen');
    } finally {
      clearTimeout(timer);
    }
  }
  throw httpError(502, 'Demasiadas redirecciones');
}

// GET /api/image-proxy?url=https://…
router.get('/', limiter, async (req, res) => {
  const url = String(req.query.url || '').trim();
  if (!/^https:\/\/[^\s]+$/i.test(url) || url.length > 1500) throw httpError(400, 'URL de imagen inválida');

  const known = await Product.exists({ $or: [{ images: url }, { 'variants.image': url }] });
  if (!known) throw httpError(404, 'Imagen no encontrada');

  const { buf, type } = await fetchImage(url);
  res.set({ 'Content-Type': type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  res.send(buf);
});

export default router;
