import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';

/**
 * A full-screen figure viewer. Any paper image opens it; the arrows step
 * through the other figures on the same page, in reading order.
 */

export interface LightboxFigure {
  src: string;
  caption: string;
}

const OPEN_EVENT = 'figure-lightbox:open';

/** Images on the page that the lightbox can step through. */
const FIGURE_SELECTOR = 'img[data-figure]';

function pageFigures(): LightboxFigure[] {
  const seen = new Set<string>();
  const out: LightboxFigure[] = [];
  for (const node of document.querySelectorAll<HTMLImageElement>(FIGURE_SELECTOR)) {
    const src = node.getAttribute('src') ?? '';
    if (!src || seen.has(src)) continue;
    seen.add(src);
    out.push({ src, caption: node.dataset.caption || node.alt || '' });
  }
  return out;
}

/** Open the viewer on one figure. */
export function openFigure(src: string, caption = '') {
  window.dispatchEvent(new CustomEvent<LightboxFigure>(OPEN_EVENT, { detail: { src, caption } }));
}

export function FigureLightbox() {
  const [figures, setFigures] = useState<LightboxFigure[]>([]);
  const [index, setIndex] = useState(-1);
  const [zoomed, setZoomed] = useState(false);
  const returnFocus = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const { src, caption } = (event as CustomEvent<LightboxFigure>).detail;
      const list = pageFigures();
      let at = list.findIndex((figure) => figure.src === src);
      if (at < 0) {
        list.unshift({ src, caption });
        at = 0;
      } else if (caption && !list[at].caption) {
        list[at] = { src, caption };
      }
      returnFocus.current = document.activeElement;
      setFigures(list);
      setIndex(at);
      setZoomed(false);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const open = index >= 0 && index < figures.length;

  const close = useCallback(() => {
    setIndex(-1);
    const target = returnFocus.current;
    if (target instanceof HTMLElement) target.focus();
  }, []);

  const step = useCallback(
    (delta: number) => {
      if (figures.length < 2) return;
      setIndex((current) => (current + delta + figures.length) % figures.length);
      setZoomed(false);
    },
    [figures.length],
  );

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      } else if (event.key === 'ArrowRight') {
        step(1);
      } else if (event.key === 'ArrowLeft') {
        step(-1);
      } else if (event.key === 'Tab' && dialogRef.current) {
        const focusable = [
          ...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]'),
        ];
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, close, step]);

  if (!open) return null;
  const figure = figures[index];

  return (
    <div ref={dialogRef} className="lightbox" role="dialog" aria-modal="true" aria-label="Figure viewer" onClick={close}>
      <div className="lightbox-bar" onClick={(event) => event.stopPropagation()}>
        <span className="lightbox-count">
          {figures.length > 1 ? `Figure ${index + 1} of ${figures.length}` : 'Figure'}
        </span>
        <button
          type="button"
          className="lightbox-btn"
          aria-pressed={zoomed}
          onClick={() => setZoomed((value) => !value)}
          title={zoomed ? 'Fit to screen' : 'Show at full size'}
        >
          {zoomed ? <ZoomOut size={18} aria-hidden /> : <ZoomIn size={18} aria-hidden />}
          <span className="sr-only">{zoomed ? 'Fit to screen' : 'Show at full size'}</span>
        </button>
        <a className="lightbox-btn" href={figure.src} target="_blank" rel="noreferrer noopener" title="Open the original image">
          <ExternalLink size={18} aria-hidden />
          <span className="sr-only">Open the original image (opens in a new tab)</span>
        </a>
        <button type="button" className="lightbox-btn" onClick={close} ref={closeButton} title="Close (Esc)">
          <X size={20} aria-hidden />
          <span className="sr-only">Close</span>
        </button>
      </div>

      <div className={`lightbox-stage ${zoomed ? 'zoomed' : ''}`}>
        <img
          src={figure.src}
          alt={figure.caption}
          onClick={(event) => {
            event.stopPropagation();
            setZoomed((value) => !value);
          }}
        />
      </div>

      {figures.length > 1 && (
        <>
          <button
            type="button"
            className="lightbox-nav prev"
            onClick={(event) => {
              event.stopPropagation();
              step(-1);
            }}
          >
            <ChevronLeft size={28} aria-hidden />
            <span className="sr-only">Previous figure</span>
          </button>
          <button
            type="button"
            className="lightbox-nav next"
            onClick={(event) => {
              event.stopPropagation();
              step(1);
            }}
          >
            <ChevronRight size={28} aria-hidden />
            <span className="sr-only">Next figure</span>
          </button>
        </>
      )}

      {figure.caption && (
        <p className="lightbox-caption" onClick={(event) => event.stopPropagation()}>
          {figure.caption}
        </p>
      )}
    </div>
  );
}
