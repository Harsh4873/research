import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import { FileUp, ListTree } from 'lucide-react';
import type { Block, ListBlock, ParsedDoc } from '../model';
import { findQuotePage } from '../lib/locate-quote';
import { scrollInPane } from '../lib/scroll';
import { readReadingState, saveReadingState } from '../lib/reading-state';
import { FONT_SIZE_STEPS, stepOption, type ReadingPrefs } from '../lib/reading-prefs';
import { InlineRuns } from './Inline';
import { DocTable } from './DocTable';
import type { LocateRequest } from './PdfPane';

export type PdfLoadStatus = 'loading' | 'checking' | 'ready' | 'missing' | 'error';

function listText(list: ListBlock): string {
  return list.items
    .map((item) => [item.text, item.children ? listText(item.children) : ''].filter(Boolean).join(' '))
    .join(' ');
}

function blockText(block: Block): string {
  switch (block.type) {
    case 'heading':
    case 'para':
      return block.text;
    case 'list':
      return listText(block);
    case 'table':
      return [block.header.join(' '), ...block.rows.map((row) => row.join(' '))].join(' ');
    case 'quote':
      return block.blocks.map(blockText).join(' ');
    case 'code':
      return block.code;
    default:
      return '';
  }
}

function ArticleBlock({ block }: { block: Block }) {
  switch (block.type) {
    case 'heading': {
      const depth = Math.min(6, block.depth + 1);
      const Tag = `h${depth}` as 'h2';
      return (
        <Tag>
          <InlineRuns runs={block.inlines} />
        </Tag>
      );
    }
    case 'para':
      return (
        <p>
          <InlineRuns runs={block.inlines} />
        </p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag>
          {block.items.map((item, index) => (
            <li key={index}>
              <InlineRuns runs={item.inlines} />
              {item.children && <ArticleBlock block={item.children} />}
            </li>
          ))}
        </Tag>
      );
    }
    case 'table':
      return <DocTable block={block} />;
    case 'quote':
      return (
        <blockquote>
          {block.blocks.map((child, index) => (
            <ArticleBlock key={index} block={child} />
          ))}
        </blockquote>
      );
    case 'code':
      return (
        <pre>
          <code>{block.code}</code>
        </pre>
      );
    case 'rule':
      return <hr />;
    default:
      return null;
  }
}

const SERIF_STACK = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, Cambria, serif";
const SANS_STACK = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function ArticlePane({
  doc,
  locate,
  status,
  onFile,
  onRetry,
  setId,
  prefs,
  onPrefsChange,
}: {
  doc: ParsedDoc;
  locate: LocateRequest | null;
  status: PdfLoadStatus;
  onFile: (file: File) => void;
  onRetry?: () => void;
  setId?: string;
  prefs?: ReadingPrefs;
  onPrefsChange?: (patch: Partial<ReadingPrefs>) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const restoredForRef = useRef<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [current, setCurrent] = useState(-1);
  const outline = useMemo(
    () =>
      doc.blocks.flatMap((block, index) =>
        block.type === 'heading' && block.depth >= 2 && block.depth <= 3 && block.text.trim()
          ? [{ index, title: block.text.trim(), depth: block.depth }]
          : [],
      ),
    [doc],
  );

  // Restore scroll position once per opened paper unless jumping to a quote.
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane || !setId || locate || restoredForRef.current === setId) return;
    const saved = readReadingState(setId);
    restoredForRef.current = setId;
    if (!saved?.articleProgress || saved.articleProgress <= 0.01) return;
    const target = saved.articleProgress;
    const frame = window.requestAnimationFrame(() => {
      const room = pane.scrollHeight - pane.clientHeight;
      if (room > 0) pane.scrollTop = Math.round(target * room);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [setId, locate, doc]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let frame = 0;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      frame = 0;
      const room = pane.scrollHeight - pane.clientHeight;
      const nextProgress = room > 0 ? Math.min(1, Math.max(0, pane.scrollTop / room)) : 0;
      setProgress(nextProgress);
      const top = pane.getBoundingClientRect().top + 72;
      let at = -1;
      for (const item of outline) {
        const node = document.getElementById(`art-h-${item.index}`);
        if (node && node.getBoundingClientRect().top <= top) at = item.index;
        else if (node) break;
      }
      setCurrent(at);
      return nextProgress;
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        const nextProgress = measure();
        if (setId) {
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            saveReadingState(setId, { articleProgress: nextProgress });
          }, 350);
        }
      });
    };
    measure();
    pane.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      pane.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
      clearTimeout(saveTimer);
    };
  }, [outline, setId]);

  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [miss, setMiss] = useState(false);

  useEffect(() => {
    if (!locate) return;
    const root = rootRef.current;
    if (!root) return;
    const blocks = [...root.querySelectorAll<HTMLElement>('[data-text]')];
    const texts = blocks.map((element) => element.dataset.text ?? '');
    const index = findQuotePage(texts, locate.text);
    blocks.forEach((element, blockIndex) => element.classList.toggle('source-hit', blockIndex === index));
    setMiss(index < 0);
    if (index >= 0 && blocks[index]) scrollInPane(blocks[index], 'center');
  }, [locate]);

  const take = (file: File | undefined) => {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return;
    onFile(file);
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragOver(false);
    take(event.dataTransfer.files[0]);
  };

  const articleStyle = prefs
    ? ({
        '--article-size': `${prefs.fontSize}px`,
        '--article-font': prefs.font === 'sans' ? SANS_STACK : SERIF_STACK,
      } as CSSProperties)
    : undefined;

  return (
    <div
      ref={paneRef}
      className={`article-pane ${dragOver ? 'article-pane-drop' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <div className="article-outline">
        {outline.length >= 2 && (
          <label className="article-outline-pick">
            <ListTree size={14} aria-hidden />
            <span className="sr-only">Jump to section</span>
            <select
              value={current >= 0 ? String(current) : ''}
              onChange={(event) => {
                const node = document.getElementById(`art-h-${event.target.value}`);
                if (node) scrollInPane(node, 'start');
              }}
            >
              <option value="" disabled>
                Jump to a section ({outline.length})
              </option>
              {outline.map((item) => (
                <option key={item.index} value={String(item.index)}>
                  {item.depth === 3 ? '\u2003' : ''}
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {prefs && onPrefsChange && (
          <div className="article-type-controls" role="group" aria-label="Text size and style">
            <button
              type="button"
              className={`article-font-btn ${prefs.font === 'serif' ? 'is-active' : ''}`}
              aria-pressed={prefs.font === 'serif'}
              title="Serif font"
              onClick={() => onPrefsChange({ font: 'serif' })}
            >
              Serif
            </button>
            <button
              type="button"
              className={`article-font-btn ${prefs.font === 'sans' ? 'is-active' : ''}`}
              aria-pressed={prefs.font === 'sans'}
              title="Sans-serif font"
              onClick={() => onPrefsChange({ font: 'sans' })}
            >
              Sans
            </button>
            <button
              type="button"
              className="article-size-btn"
              aria-label="Smaller text"
              title="Smaller text"
              disabled={prefs.fontSize <= FONT_SIZE_STEPS[0]}
              onClick={() => onPrefsChange({ fontSize: stepOption(FONT_SIZE_STEPS, prefs.fontSize, -1) })}
            >
              A−
            </button>
            <button
              type="button"
              className="article-size-btn"
              aria-label="Larger text"
              title="Larger text"
              disabled={prefs.fontSize >= FONT_SIZE_STEPS[FONT_SIZE_STEPS.length - 1]}
              onClick={() => onPrefsChange({ fontSize: stepOption(FONT_SIZE_STEPS, prefs.fontSize, 1) })}
            >
              A+
            </button>
          </div>
        )}
        <div className="article-progress" aria-hidden>
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
      <div className="article-attach" hidden={status === 'ready' || status === 'checking' || status === 'loading'}>
        <FileUp size={16} aria-hidden />
        <span>
          {status === 'error' ? (
            <>
              The PDF didn’t download.{' '}
              {onRetry && (
                <>
                  <button type="button" className="link-btn" onClick={onRetry}>Try again</button>, or{' '}
                </>
              )}
              <button type="button" className="link-btn" onClick={() => inputRef.current?.click()}>add it yourself</button>.
            </>
          ) : (
            <>
              Have the PDF?{' '}
              <button type="button" className="link-btn" onClick={() => inputRef.current?.click()}>Add it</button>{' '}
              to see the original pages.
            </>
          )}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(event) => {
            take(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>
      {miss && (
        <p className="locate-miss" role="status">
          That line isn’t in the extracted text.
        </p>
      )}
      <article className="article" ref={rootRef} style={articleStyle}>
        {doc.blocks.map((block, index) => {
          const text = blockText(block);
          if (!text.trim()) {
            return <ArticleBlock key={index} block={block} />;
          }
          return (
            <div key={index} data-text={text} id={block.type === 'heading' ? `art-h-${index}` : undefined}>
              <ArticleBlock block={block} />
            </div>
          );
        })}
      </article>
    </div>
  );
}
