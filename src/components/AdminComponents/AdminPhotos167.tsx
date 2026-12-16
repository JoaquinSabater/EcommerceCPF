'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, ImageIcon, RefreshCw, Upload, X } from 'lucide-react';
import styles from './adminPhotos167.module.css';

const enabled = process.env.NEXT_PUBLIC_ADMIN_PHOTOS_V167 === '1';
const labels = { cover: 'Portada', photo: 'Foto 1', photo2: 'Foto 2', photo3: 'Foto 3', photo4: 'Foto 4' };
type Slot = keyof typeof labels;
const slots = Object.keys(labels) as Slot[];
const formats = ['image/jpeg', 'image/png', 'image/webp'];
type Gallery = { itemId: number; version: string; photos: Record<Slot, string | null> };
type Props = { item: { id: number; nombre: string }; onClose?: () => void; onStaffExpired?: () => void };

function validGallery(data: Partial<Gallery> | null, id: number): data is Gallery {
  if (!data || data.itemId !== id || typeof data.version !== 'string' || !data.version || !data.photos) return false;
  return slots.every(slot => {
    const url = data.photos?.[slot];
    return url === null || (typeof url === 'string' && url.startsWith('https://'));
  });
}

function CurrentPhoto({ url, alt }: { url: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className={styles.empty} role="img" aria-label={url ? 'Vista no disponible' : 'Sin foto'}>
    <ImageIcon size={22} aria-hidden />
  </span>;
  return <img src={url} alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export default function AdminPhotos167({ item, onClose, onStaffExpired }: Props) {
  const title = useId();
  const hint = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [slot, setSlot] = useState<Slot>('cover');
  const [selection, setSelection] = useState<{ file: File; url: string } | null>(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [busy, setBusy] = useState<'loading' | 'saving' | null>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (selection) return () => URL.revokeObjectURL(selection.url);
  }, [selection]);

  const request = useCallback(async (upload?: FormData) => {
    if (!enabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(upload ? 'saving' : 'loading');
    setError('');
    setNotice('');
    const timeout = window.setTimeout(() => controller.abort(), 45000);
    try {
      const endpoint = onStaffExpired ? '/api/fotos/imagen' : '/api/admin/items/fotos';
      const response = await fetch(endpoint + '?id=' + item.id, {
        method: upload ? 'POST' : 'GET', body: upload, cache: 'no-store',
        credentials: 'same-origin', mode: 'same-origin', redirect: 'error', signal: controller.signal
      });
      if (active.current !== controller) return;
      if (onStaffExpired && (response.status === 401 || response.status === 403)) {
        onStaffExpired();
        return;
      }
      if (response.status === 409) {
        setGallery(null);
        setError(upload
          ? 'Otra persona pudo haber actualizado la ficha. Volvé a consultar y revisá la posición antes de elegir el archivo de nuevo.'
          : 'Hay más de una ficha para este ítem. Pedí a Sistemas que la revise antes de cargar imágenes.');
        return;
      }
      const data = await response.json();
      if (active.current !== controller) return;
      if (!response.ok && response.status < 500) {
        if (!upload || response.status === 401 || response.status === 403) setGallery(null);
        setError(typeof data?.error === 'string' && data.error ? data.error : 'No se pudo completar la operación.');
        return;
      }
      const target = upload?.get('slot') as Slot | undefined;
      if (!response.ok || !validGallery(data, item.id) || (target && !data.photos[target])) {
        throw new Error('Respuesta sin confirmar');
      }
      setGallery(data);
      if (target) setNotice('Foto guardada en ' + labels[target] + '.');
    } catch {
      if (active.current !== controller) return;
      // Un corte durante el envío puede ocurrir después de guardar en el servidor.
      // Nunca repetir el POST automáticamente ni reutilizar una versión incierta.
      setGallery(null);
      setError(upload
        ? 'No pudimos confirmar el guardado. Volvé a consultar las fotos antes de intentarlo de nuevo.'
        : 'No se pudieron consultar las fotos. Volvé a intentarlo.');
    } finally {
      window.clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setSelection(null);
        setBusy(null);
      }
    }
  }, [item.id, onStaffExpired]);

  useEffect(() => {
    const node = dialog.current;
    if (!enabled || !node) return;
    node.showModal();
    void request();
    return () => {
      active.current?.abort();
      active.current = null;
      node.close();
    };
  }, [request]);

  if (!enabled) return null;
  const current = gallery?.photos[slot] ?? null;
  const saving = busy === 'saving';
  const close = () => {
    if (saving) return;
    dialog.current?.close();
    onClose?.();
  };
  const choose = (file: File) => {
    setNotice('');
    setError('');
    setSelection(null);
    setPreviewReady(false);
    if (!formats.includes(file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      setError('Elegí un archivo JPEG, PNG o WebP de hasta 5 MiB que no esté vacío.');
      return;
    }
    setSelection({ file, url: URL.createObjectURL(file) });
  };
  const save = () => {
    if (!selection || !previewReady || !gallery || busy) return;
    const data = new FormData();
    data.set('slot', slot);
    data.set('version', gallery.version);
    data.set('file', selection.file);
    void request(data);
  };

  return <dialog className={styles.dialog} ref={dialog} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className={styles.header}>
      <div>
        <span className={styles.eyebrow}>Ítem · ID {item.id}</span>
        <h2 id={title}>Fotos de {item.nombre}</h2>
      </div>
      <button type="button" aria-label="Cerrar" disabled={saving} onClick={close}><X size={22} aria-hidden /></button>
    </div>
    <div className={styles.content} aria-busy={!!busy}>
      <div className={styles.toolbar}>
        <p>Elegí una posición para editar.</p>
        <button type="button" disabled={!!busy || !!selection} onClick={() => void request()}>
          <RefreshCw size={15} aria-hidden /> Volver a consultar
        </button>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {(busy || notice) && <p role="status" className={styles.status}>
        {!busy && <Check size={18} aria-hidden />}
        {saving ? 'Guardando foto…' : busy ? 'Cargando fotos…' : notice}
      </p>}
      {gallery && <>
        <div className={styles.slots} role="group" aria-label="Posiciones de las fotos">
          {slots.map(key => <button type="button" key={key} data-photo-slot={key} aria-pressed={key === slot}
            disabled={!!busy || !!selection} onClick={() => { setSlot(key); setError(''); setNotice(''); }}>
            <span className={styles.thumb}>
              <CurrentPhoto key={gallery.photos[key]} url={gallery.photos[key]} alt="" />
            </span>
            {labels[key]}
          </button>)}
        </div>
        <div className={styles.compare}>
          <figure>
            <figcaption>{labels[slot]} · {current ? 'Actual' : 'Sin foto visible'}</figcaption>
            <div className={styles.preview}>
              <CurrentPhoto key={current} url={current} alt={labels[slot] + ' actual'} />
            </div>
          </figure>
          {selection && <figure>
            <figcaption>Vista previa</figcaption>
            <div className={styles.preview}>
              <img key={selection.url} src={selection.url} alt="Foto nueva sin guardar"
                onLoad={() => setPreviewReady(true)}
                onError={() => { setSelection(null); setError('No se puede mostrar esa imagen. Elegí otro archivo.'); }} />
            </div>
          </figure>}
        </div>
        <div className={styles.picker}>
          <label>
            <Upload size={17} aria-hidden />{selection ? 'Elegir otro archivo' : 'Elegir archivo'}
            <input type="file" accept={formats.join(',')} aria-describedby={hint} disabled={!!busy}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) choose(file);
              }} />
          </label>
          <div>
            {selection && <strong>{selection.file.name}</strong>}
            <span id={hint}>JPEG, PNG o WebP · Hasta 5 MiB</span>
          </div>
        </div>
        {selection && <p className={styles.note}>
          {current ? 'Se reemplazará la imagen de ' : 'Se guardará la imagen en '}{labels[slot]}.
          {slot !== 'cover' && ' Si la portada usa esta posición, también mostrará la foto nueva.'}
        </p>}
      </>}
    </div>
    {gallery && <div className={styles.actions}>
      {selection && <button type="button" disabled={!!busy} onClick={() => setSelection(null)}>Descartar selección</button>}
      <button className={styles.save} type="button" disabled={!!busy || !selection || !previewReady} onClick={save}>
        {saving ? 'Guardando…' : current ? 'Reemplazar foto' : 'Guardar foto'}
      </button>
    </div>}
  </dialog>;
}
