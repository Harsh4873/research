import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { FileUp, ListTree } from 'lucide-react';
import type { Block, ListBlock, ParsedDoc } from '../model';
import { findQuotePage } from '../lib/locate-quote';
import { scrollInPane } from '../lib/scroll';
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

export function ArticlePane({
  doc,
  locate,
  status,
  onFile,
  onRetry,
}: {
  doc: ParsedDoc;
  locate: LocateRequest | null;
  status: PdfLoadStatus;
  onFile: (file: File) => void;
  onRetry?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const room = pane.scrollHeight - pane.clientHeight;
      setProgress(room > 0 ? Math.min(1, pane.scrollTop / room) : 0);
      const top = pane.getBoundingClientRect().top + 72;
      let at = -1;
      for (const item of outline) {
        const node = document.getElementById(`art-h-${item.index}`);
        if (node && node.getBoundingClientRect().top <= top) at = item.index;
        else if (node) break;
      }
      setCurrent(at);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    pane.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      pane.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [outline]);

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
        <span className="article-outline-pct" aria-label="Read so far">{Math.round(progress * 100)}%</span>
        <div className="article-progress" aria-hidden>
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      </div>
      <div className="article-attach">
        <FileUp size={16} aria-hidden />
        <span>
          {status === 'ready' ? (
            'A PDF is on this device. Switch to PDF to scroll the original. Citations still jump in this text.'
          ) : status === 'error' ? (
            <>
              The PDF could not be downloaded.{' '}
              {onRetry && (
                <button type="button" className="link-btn" onClick={onRetry}>
                  Try again
                </button>
              )}{' '}
              or{' '}
              <button type="button" className="link-btn" onClick={() => inputRef.current?.click()}>
                add a PDF
              </button>
              . You can keep reading this text.
            </>
          ) : status === 'checking' || status === 'loading' ? (
            'Looking for an open-access PDF. You can read this text while that finishes.'
          ) : (
            <>
              No PDF on this device yet.{' '}
              <button type="button" className="link-btn" onClick={() => inputRef.current?.click()}>
                Add the PDF
              </button>{' '}
              to scroll the original. Citations still jump in this text.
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
      <article className="article" ref={rootRef}>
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
