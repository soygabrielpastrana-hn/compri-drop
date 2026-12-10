import { useEffect, useRef, useState } from 'react';
import { api, mediaUrl } from '../../lib/api.js';
import { fitImage } from './ImageUploader.jsx';

// Imagen por enlace: se pega la URL directa y se ve la vista previa en tiempo real (con el mismo recorte del sitio).
// Con allowUpload también se puede subir un archivo, pero eso SÍ ocupa espacio en la base de datos: mejor usar enlaces.
export default function ImageUrlField({ value, onChange, width = 1200, height = 400, label = 'Imagen', compact = false, allowUpload = false }) {
  const [state, setState] = useState('idle'); // idle | loading | ok | error
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInput = useRef(null);
  const url = (value || '').trim();

  useEffect(() => {
    if (!url) {
      setState('idle');
      return undefined;
    }
    setState('loading');
    let alive = true;
    const timer = setTimeout(() => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => alive && setState('ok');
      img.onerror = () => alive && setState('error');
      img.src = mediaUrl(url);
    }, 450); // espera a que termines de pegar/escribir
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url]);

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setUploadError('Usa una imagen JPG, PNG o WebP');
    setUploading(true);
    setUploadError('');
    try {
      const { blob } = await fitImage(file, width, height);
      const { url: uploaded } = await api.admin.uploadImage(blob, file.name);
      onChange(uploaded);
    } catch (err) {
      setUploadError(err.message || 'No se pudo subir la imagen');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      {label && <p className="text-sm font-medium">{label}</p>}
      <input
        value={value || ''}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder="Pega aquí el enlace directo de la imagen (https://…)"
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-brand-600"
        inputMode="url"
        autoComplete="off"
      />

      <div className="overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200" style={{ aspectRatio: `${width} / ${height}` }}>
        {state === 'ok' ? (
          <img src={mediaUrl(url)} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center px-3 text-center text-xs text-slate-400">
            {state === 'loading' ? 'Cargando vista previa…' : state === 'error' ? 'No se pudo cargar la imagen' : `Vista previa · ${width} × ${height} px`}
          </div>
        )}
      </div>

      {state === 'ok' && <p className="text-xs text-green-600">✓ Imagen válida</p>}
      {state === 'error' && (
        <p className="text-xs text-red-600">
          Ese enlace no abre una imagen. Debe ser un enlace directo (termina en .jpg, .png o .webp): clic derecho sobre la imagen → “Copiar dirección de la imagen”.
        </p>
      )}
      {/^http:\/\//i.test(url) && <p className="text-xs text-amber-600">Usa un enlace que empiece con https:// (si no, el navegador puede bloquearla).</p>}

      {allowUpload && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
          <button type="button" disabled={uploading} onClick={() => fileInput.current?.click()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-60">
            {uploading ? 'Subiendo…' : 'O subir un archivo'}
          </button>
          <span className="text-[11px] text-slate-400">Se guarda en tu base de datos y ocupa espacio: prefiere un enlace.</span>
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} className="hidden" />
        </div>
      )}
      {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
      {!compact && <p className="text-[11px] text-slate-400">Tamaño recomendado: {width} × {height} px. Se muestra recortada al centro.</p>}
    </div>
  );
}
