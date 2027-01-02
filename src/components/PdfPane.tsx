import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, TextLayer } from 'pdfjs-dist';
import { findItemSpan, findQuotePage, pageText } from '../lib/locate-quote';
import { scrollInPane } from '../lib/scroll';
import { readReadingState, saveReadingState } from '../lib/reading-state';
import { PDF_ZOOM_STEPS, stepOption } from '../lib/reading-prefs';
import '../pdf-text.css';

type PdfjsApi = typeof import('pdfjs-dist');

export interface LocateRequest {
  text: string;
  id: number;
}

interface PdfPaneProps {
  bytes: ArrayBuffer;
  locate: LocateRequest | null;
  setId?: string;
  zoom?: number;
  onZoomChange?: (next: number) => void;
}

export function PdfPane({ bytes, locate, setId, zoom = 1, onZoomChange }: PdfPaneProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfjs, setPdfjs] = useState<PdfjsApi | null>(null);
  const [pageTexts, setPageTexts] = useState<string[] | null>(null);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const restoredForRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | undefined;
    setError(null);
    setPageTexts(null);
    setDoc(null);
    void (async () => {
      try {
        const { loadPdfjs } = await import('../lib/pdf-import');
        const lib = await loadPdfjs();
        if (cancelled) return;
        task = lib.getDocument({ data: bytes.slice(0), useSystemFonts: true });
        const next = await task.promise;
        if (cancelled) return;
        setPdfjs(lib);
        setDoc(next);
      } catch {
        if (!cancelled) setError('This PDF could not be opened.');
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy().catch(() => {});
    };
  }, [bytes]);

  // Restore last viewed page once per opened PDF unless jumping to a quote.
  useEffect(() => {
    if (!doc || !setId || locate || restoredForRef.current === setId) return;
    const saved = readReadingState(setId);
    if (!saved?.pdfPage || saved.pdfPage <= 1 || saved.pdfPage > doc.numPages) {
      restoredForRef.current = setId;
      return;
    }
    const target = saved.pdfPage;
    const frame = window.requestAnimationFrame(() => {
      const node = scrollerRef.current?.querySelector<HTMLElement>(`[data-page="${target}"]`);
      if (node) {
        restoredForRef.current = setId;
        scrollInPane(node, 'start');
        setCurrentPage(target);
        setPageInput(String(target));
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [doc, setId, locate, width]);

  // Track visible page and persist reading position.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !doc) return;
    let frame = 0;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      frame = 0;
      const top = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.25;
      const pages = [...scroller.querySelectorAll<HTMLElement>('[data-page]')];
      let visible = 1;
      for (const node of pages) {
        const box = node.getBoundingClientRect();
        if (box.top <= top) visible = Number(node.dataset.page) || visible;
        else break;
      }
      setCurrentPage(visible);
      setPageInput(String(visible));
      if (setId) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          saveReadingState(setId, { pdfPage: visible, pdfPages: doc.numPages });
        }, 350);
      }
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      clearTimeout(saveTimer);
    };
  }, [doc, setId]);

  const needsIndex = locate !== null;
  useEffect(() => {
    if (!doc || !needsIndex) return;
    let cancelled = false;
    void (async () => {
      const texts: string[] = [];
      for (let number = 1; number <= doc.numPages; number += 1) {
        if (cancelled) return;
        try {
          const page = await doc.getPage(number);
          const content = await page.getTextContent();
          texts.push(pageText(content.items.flatMap((item) => 'str' in item ? [item.str] : [])));
        } catch {
          // A damaged page can still have readable pages on either side.
          texts.push('');
        }
      }
      if (!cancelled) setPageTexts(texts);
    })();
    return () => { cancelled = true; };
  }, [doc, needsIndex]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !doc) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const observer = new ResizeObserver(([entry]) => {
      // The reader can be hidden behind Tools on phones. Retain its last visible size.
      const next = entry.contentRect.width;
      if (next <= 0) return;
      clearTimeout(timer);
      // Re-render pages once a panel drag settles, not on every frame of it.
      if (first) { first = false; setWidth(next); } else timer = setTimeout(() => setWidth(next), 140);
    });
    observer.observe(scroller);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [doc]);

  const pageIndex = useMemo(
    () => locate && pageTexts ? findQuotePage(pageTexts, locate.text) : -1, [locate, pageTexts],
  );
  useEffect(() => {
    const page = scrollerRef.current?.querySelector<HTMLElement>(`[data-page="${pageIndex + 1}"]`);
    if (page) scrollInPane(page, 'start');
  }, [locate, pageIndex]);

  const jumpToPage = (event: FormEvent) => {
    event.preventDefault();
    if (!doc) return;
    const target = Math.max(1, Math.min(doc.numPages, Number.parseInt(pageInput, 10) || 1));
    setCurrentPage(target);
    setPageInput(String(target));
    if (setId) saveReadingState(setId, { pdfPage: target, pdfPages: doc.numPages });
    const node = scrollerRef.current?.querySelector<HTMLElement>(`[data-page="${target}"]`);
    if (node) scrollInPane(node, 'start');
  };

  if (error) return <p className="doc-status" role="status">{error}</p>;
  if (!doc || !pdfjs) return <p className="doc-status">Opening the PDF…</p>;
  return (
    <div className="pdf-shell">
      <div className="pdf-toolbar" role="toolbar" aria-label="PDF controls">
        <form className="pdf-page-form" onSubmit={jumpToPage}>
          <label htmlFor="pdf-page-input" className="sr-only">Page number</label>
          <span>Page</span>
          <input
            id="pdf-page-input"
            type="text"
            inputMode="numeric"
            className="pdf-page-input"
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            onBlur={() => setPageInput(String(currentPage))}
          />
          <span>of {doc.numPages}</span>
        </form>
        {onZoomChange && (
          <div className="pdf-zoom-group" role="group" aria-label="PDF zoom">
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={zoom <= PDF_ZOOM_STEPS[0]}
              onClick={() => onZoomChange(stepOption(PDF_ZOOM_STEPS, zoom, -1))}
            >
              <Minus size={14} aria-hidden />
            </button>
            <button
              type="button"
              className="pdf-zoom-reset"
              title="Reset zoom"
              onClick={() => onZoomChange(1)}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={zoom >= PDF_ZOOM_STEPS[PDF_ZOOM_STEPS.length - 1]}
              onClick={() => onZoomChange(stepOption(PDF_ZOOM_STEPS, zoom, 1))}
            >
              <Plus size={14} aria-hidden />
            </button>
          </div>
        )}
      </div>
      <div className="pdf-stack" ref={scrollerRef}>
        {locate && pageTexts && pageIndex < 0 && (
          <p className="locate-miss" role="status">Couldn’t find that line in the PDF.</p>
        )}
        {Array.from({ length: doc.numPages }, (_, index) => (
          <PdfPage
            key={index + 1}
            doc={doc}
            pdfjs={pdfjs}
            pageNumber={index + 1}
            width={width * zoom}
            locate={index === pageIndex ? locate : null}
            root={scrollerRef}
          />
        ))}
      </div>
    </div>
  );
}

/** How far a page sits outside the scroller, or null when the scroller is not on screen. */
function pageGap(scroller: HTMLElement, element: HTMLElement): number | null {
  if (scroller.clientHeight === 0 || scroller.clientWidth === 0) return null;
  const root = scroller.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  if (box.height === 0) return null;
  return Math.max(root.top - box.bottom, box.top - root.bottom, 0);
}

function PdfPage({ doc, pdfjs, pageNumber, width, locate, root }: {
  doc: PDFDocumentProxy;
  pdfjs: PdfjsApi;
  pageNumber: number;
  width: number;
  locate: LocateRequest | null;
  root: RefObject<HTMLDivElement | null>;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [layer, setLayer] = useState<TextLayer | null>(null);
  const [nearby, setNearby] = useState(pageNumber <= 2);
  const [error, setError] = useState('');
  const [textError, setTextError] = useState(false);
  const show = nearby || !!locate;

  useEffect(() => {
    let cancelled = false;
    setError('');
    void doc.getPage(pageNumber).then(
      (next) => { if (!cancelled) setPage(next); },
      () => { if (!cancelled) setError(`Page ${pageNumber} could not be opened.`); },
    );
    return () => { cancelled = true; };
  }, [doc, pageNumber]);

  const viewport = useMemo(() => {
    if (!page || width <= 0) return null;
    const base = page.getViewport({ scale: 1 });
    return page.getViewport({ scale: Math.min(2.4, width / base.width) });
  }, [page, width]);

  useEffect(() => {
    const element = wrapRef.current;
    const scroller = root.current;
    if (!element || !scroller || !viewport) return;
    const update = () => {
      const gap = pageGap(scroller, element);
      if (gap === null) return;
      if (gap <= 700) setNearby(true);
      else if (gap > 1600) setNearby(false);
    };
    const showNear = new IntersectionObserver(update, { root: scroller, rootMargin: '700px 0px' });
    const hideFar = new IntersectionObserver(update, { root: scroller, rootMargin: '1600px 0px' });
    const resize = new ResizeObserver(update);
    showNear.observe(element);
    hideFar.observe(element);
    resize.observe(scroller);
    return () => {
      showNear.disconnect();
      hideFar.disconnect();
      resize.disconnect();
    };
  }, [root, viewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!show || !canvas || !page || !viewport) return;
    let cancelled = false;
    let task: ReturnType<PDFPageProxy['render']> | undefined;
    setError('');
    void (async () => {
      try {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.floor(viewport.width * ratio));
        canvas.height = Math.max(1, Math.floor(viewport.height * ratio));
        task = page.render({ canvas, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
        await task.promise;
      } catch {
        if (!cancelled) setError(`Page ${pageNumber} could not be drawn.`);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [page, pageNumber, show, viewport]);

  useEffect(() => {
    setLayer(null);
    setTextError(false);
    const container = textRef.current;
    if (!show || !container || !page || !viewport) return;
    let cancelled = false;
    let textLayer: TextLayer | undefined;
    container.style.setProperty('--total-scale-factor', String(viewport.scale * page.userUnit));
    void (async () => {
      try {
        textLayer = new pdfjs.TextLayer({ container, viewport, textContentSource: page.streamTextContent() });
        await textLayer.render();
        if (!cancelled) setLayer(textLayer);
      } catch {
        if (!cancelled) setTextError(true);
      }
    })();
    return () => {
      cancelled = true;
      textLayer?.cancel();
      container.replaceChildren();
    };
  }, [page, pdfjs, show, viewport]);

  useEffect(() => {
    if (!layer || !locate) return;
    const match = findItemSpan(layer.textContentItemsStr, locate.text);
    if (!match) return;
    const marked = layer.textDivs.slice(match.start, match.end + 1);
    marked.forEach((element) => element.classList.add('pdf-text-hit'));
    const first = marked.find((element) => element.isConnected);
    if (first) scrollInPane(first, 'center');
    return () => marked.forEach((element) => element.classList.remove('pdf-text-hit'));
  }, [layer, locate]);

  return (
    <div
      ref={wrapRef}
      className="pdf-page"
      data-page={pageNumber}
      aria-label={`Page ${pageNumber}`}
      style={viewport ? { width: viewport.width, height: viewport.height } : undefined}
    >
      {show && viewport && <>
        <canvas ref={canvasRef} aria-hidden="true" />
        <div className="pdf-text-layer" ref={textRef} />
      </>}
      {error && <p className="pdf-page-error" role="status">{error}</p>}
      {!error && textError && <p className="pdf-page-error" role="status">You can’t select text on this page.</p>}
      <span className="pdf-page-num" aria-hidden="true">{pageNumber}</span>
    </div>
  );
}
