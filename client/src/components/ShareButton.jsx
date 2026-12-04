import { useEffect, useState } from 'react';
import { Check, Copy, Download, MessageCircle, Share2, X } from 'lucide-react';
import { buildShareCard } from '../lib/shareCard.js';
import { money } from '../lib/format.js';
import { useSite } from '../context/SiteContext.jsx';

export default function ShareButton({ product, image, price }) {
  const site = useSite();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState({ status: 'idle', blob: null, url: '' }); // idle | loading | ready | error
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');

  // Enlace público del producto (en producción: https://comprihn.com/producto/…)
  const link = `${window.location.origin}/producto/${product.slug}`;
  const badges = [product.shipping.free && 'ENVÍO GRATIS', product.payment.cod && 'PAGO CONTRA ENTREGA'].filter(Boolean);
  const text = `${product.name} — ${money(price)}${badges.length ? ` · ${badges[0].toLowerCase()}` : ''}\n${link}`;
  const fileName = `compri-${product.slug}.jpg`;

  // La imagen se genera al abrir (así el botón Compartir responde de inmediato al toque, requisito de iPhone/Android)
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    let objectUrl = '';
    setCard({ status: 'loading', blob: null, url: '' });
    setMsg('');
    buildShareCard({ name: product.name, priceText: money(price), image, badges, brand: (site.siteName || 'Compri').toUpperCase() })
      .then((blob) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(blob);
        setCard({ status: 'ready', blob, url: objectUrl });
      })
      .catch(() => alive && setCard({ status: 'error', blob: null, url: '' }));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, image, price, product.slug]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const t = document.createElement('textarea'); // respaldo para navegadores sin portapapeles
      t.value = link;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    if (!card.blob) return;
    const a = document.createElement('a');
    a.href = card.url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setMsg('Imagen descargada. Si no la ves, mantén presionada la imagen de arriba y elige “Guardar imagen”.');
  };

  const share = async () => {
    if (!card.blob) return;
    const file = new File([card.blob], fileName, { type: 'image/jpeg' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: product.name, text });
        return;
      }
    } catch (err) {
      if (err?.name === 'AbortError') return; // cerró el menú de compartir
    }
    // Respaldo: descarga la imagen y abre WhatsApp con el texto y el enlace
    download();
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    setMsg('Tu navegador no puede compartir la imagen directamente: la descargamos y abrimos WhatsApp con el enlace. Adjunta la imagen desde tu galería.');
  };

  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium hover:bg-slate-50">
        <Share2 size={16} /> Compartir / Promocionar
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-900/60 p-4" role="dialog" aria-modal="true" aria-label="Compartir producto">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-bold text-brand-800">Compartir producto</h3>
              <button onClick={() => setOpen(false)} aria-label="Cerrar"><X /></button>
            </div>

            <div className="flex gap-2">
              <input readOnly value={link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs" />
              <button onClick={copy} className="flex items-center gap-1 rounded-lg bg-brand-800 px-3 text-sm text-white">
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copiado' : 'Copiar'}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-sm font-medium">
              <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 rounded-lg bg-green-600 py-2 text-white">
                <MessageCircle size={15} /> WhatsApp (enlace)
              </a>
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center rounded-lg bg-brand-600 py-2 text-white">
                Facebook
              </a>
            </div>

            <p className="mb-2 mt-5 text-sm font-medium">Imagen para estados e historias</p>
            <div className="mx-auto w-full max-w-[220px] overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200" style={{ aspectRatio: '1080 / 1920' }}>
              {card.status === 'ready' ? (
                <img src={card.url} alt={`Imagen de ${product.name}`} className="size-full object-cover" />
              ) : (
                <div className="grid size-full place-items-center px-3 text-center text-xs text-slate-400">
                  {card.status === 'error' ? 'No se pudo generar la imagen' : 'Generando imagen…'}
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button onClick={download} disabled={card.status !== 'ready'} className="flex items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 font-semibold text-white disabled:opacity-50">
                <Download size={16} /> Descargar
              </button>
              <button onClick={share} disabled={card.status !== 'ready'} className="flex items-center justify-center gap-2 rounded-xl bg-accent-400 py-3 font-semibold text-brand-900 disabled:opacity-50">
                <Share2 size={16} /> Compartir
              </button>
            </div>
            {card.status === 'error' && (
              <button onClick={() => { setOpen(false); setTimeout(() => setOpen(true), 50); }} className="mt-2 w-full text-sm text-brand-700 underline">Reintentar</button>
            )}
            {msg && <p className="mt-3 text-xs text-slate-500">{msg}</p>}
          </div>
        </div>
      )}
    </>
  );
}
