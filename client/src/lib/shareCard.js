import { API_BASE, mediaUrl } from './api.js';

// Tarjeta para estados e historias (1080 × 1920), dibujada directamente en un <canvas>:
// sin capturar el HTML, así funciona igual en Android, iOS y PC.
const W = 1080;
const H = 1920;
const NAVY = '#0F2A7A';
const BLUE = '#1B4DDB';
const YELLOW = '#FFC21A';
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

// Las fotos de otros sitios pasan por nuestro servidor (/api/image-proxy) con CORS habilitado:
// así el canvas nunca queda "contaminado" (tainted) y se puede descargar y compartir.
export function shareImageSrc(src) {
  if (!src) return '';
  if (src.startsWith('/api/')) return mediaUrl(src);
  if (API_BASE && src.startsWith(`${API_BASE}/api/`)) return src;
  return `${API_BASE}/api/image-proxy?url=${encodeURIComponent(src)}`;
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // sin foto, la tarjeta se genera igual (con una letra)
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxWidth) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  let last = cut[maxLines - 1];
  while (last.length && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
  cut[maxLines - 1] = `${last.trimEnd()}…`;
  return cut;
}

// Reduce la letra hasta que el texto quepa en el ancho
function fitFont(ctx, text, weight, startSize, maxWidth) {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px ${FONT}`;
    size -= 6;
  } while (ctx.measureText(text).width > maxWidth && size > 40);
}

// Devuelve un Blob JPEG. Nunca falla por la foto: si no carga, usa una letra.
export async function buildShareCard({ name, priceText, image, badges = [], brand = 'COMPRI', footer = 'Pídelo por WhatsApp · comprihn.com' }) {
  const img = await loadImage(shareImageSrc(image));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // Fondo azul de marca
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, NAVY);
  bg.addColorStop(1, BLUE);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = YELLOW;
  ctx.beginPath();
  ctx.arc(W - 40, 120, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Marca
  ctx.fillStyle = YELLOW;
  ctx.font = `800 54px ${FONT}`;
  ctx.fillText(brand.split('').join(' '), W / 2, 130);

  // Foto (recortada al centro dentro de un cuadro redondeado)
  const px = 100;
  const py = 190;
  const ps = 880;
  ctx.save();
  roundRect(ctx, px, py, ps, ps, 56);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();
  if (img) {
    const s = Math.max(ps / img.width, ps / img.height);
    const dw = img.width * s;
    const dh = img.height * s;
    ctx.drawImage(img, px + (ps - dw) / 2, py + (ps - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(px, py, ps, ps);
    ctx.fillStyle = BLUE;
    ctx.font = `800 360px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillText((name || 'C').trim()[0].toUpperCase(), W / 2, py + ps / 2);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // Insignias (envío gratis / contra entrega): en una fila, o apiladas si no caben
  let y = py + ps + 40;
  if (badges.length) {
    ctx.font = `800 38px ${FONT}`;
    const widths = badges.map((b) => ctx.measureText(b).width + 80);
    const total = widths.reduce((a, b) => a + b, 0) + 24 * (badges.length - 1);
    const rows = total <= 920 ? [badges.map((b, i) => [b, widths[i]])] : badges.map((b, i) => [[b, widths[i]]]);
    y += 30;
    for (const row of rows) {
      const rowW = row.reduce((a, [, w]) => a + w, 0) + 24 * (row.length - 1);
      let x = (W - rowW) / 2;
      for (const [label, w] of row) {
        roundRect(ctx, x, y, w, 76, 38);
        ctx.fillStyle = YELLOW;
        ctx.fill();
        ctx.fillStyle = NAVY;
        ctx.fillText(label, x + w / 2, y + 52);
        x += w + 24;
      }
      y += 94;
    }
  }

  // Nombre (máx. 2 líneas)
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 60px ${FONT}`;
  const lines = wrapLines(ctx, name || '', 900, 2);
  y += 40;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y + 40 + i * 74));
  y += lines.length * 74 + 50;

  // Precio
  ctx.fillStyle = YELLOW;
  fitFont(ctx, priceText, 900, 168, 940);
  ctx.fillText(priceText, W / 2, y + 130);

  // Pie
  roundRect(ctx, 90, H - 230, 900, 110, 55);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 44px ${FONT}`;
  ctx.fillText(footer, W / 2, H - 230 + 70);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo crear la imagen'))), 'image/jpeg', 0.92)
  );
}
