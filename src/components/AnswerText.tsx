import { Fragment, type ReactNode } from 'react';
import type { Block, Inline, ListBlock } from '../model';
import { parseMarkdown } from '../lib/markdown';
import { autoLink, InlineRuns } from './Inline';

interface AnswerTextProps {
  /** Markdown written by the reading assistant. Rendered as React text, never as HTML. */
  text: string;
  /** Number of supplied excerpts. When set with onCite, "[n]" markers become buttons. */
  citations?: number;
  onCite?: (index: number) => void;
}

const CITE_RE = /\[(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*)\]/g;
const ANSWER_RE = /^\s*(?:\*\*)?answer:?(?:\*\*)?:?\s*/i;

/** Parse assistant output into blocks. Images are dropped: the model has no business loading remote pictures. */
export function answerBlocks(text: string): Block[] {
  // A leading newline keeps a stray "---" line from being read as front matter.
  // "Answer:" often follows its question on the next line; give it its own paragraph so it can be hidden.
  const source = text.replace(/\n[ \t]*((?:\*\*)?answer\s*(?::\*\*|\*\*:|:))/gi, '\n\n$1');
  return parseMarkdown(`\n${source}`).blocks.map(stripImages);
}

function stripImages<T extends Block>(block: T): T {
  const clean = (runs: Inline[]): Inline[] => runs.map((run) => (run.kind === 'image' ? { kind: 'text', text: run.text } : run));
  switch (block.type) {
    case 'heading':
    case 'para':
      return { ...block, inlines: clean(block.inlines) };
    case 'list':
      return cleanList(block) as T;
    case 'quote':
      return { ...block, blocks: block.blocks.map(stripImages) };
    default:
      return block;
  }
  function cleanList(list: ListBlock): ListBlock {
    return { ...list, items: list.items.map((item) => ({ ...item, inlines: clean(item.inlines), children: item.children && cleanList(item.children) })) };
  }
}

export function AnswerText({ text, citations = 0, onCite }: AnswerTextProps) {
  const blocks = answerBlocks(text);
  const runs = (inlines: Inline[], key: string) => (
    <Runs inlines={inlines} keyPrefix={key} citations={citations} onCite={onCite} />
  );

  const list = (block: ListBlock, key: string): ReactNode => {
    const Tag = block.ordered ? 'ol' : 'ul';
    return (
      <Tag key={key}>
        {block.items.map((item, i) => (
          <li key={i}>
            {answerLine(item.text) ? <Reveal>{runs(withoutAnswerLabel(item.inlines), `${key}-${i}`)}</Reveal> : runs(item.inlines, `${key}-${i}`)}
            {item.children && list(item.children, `${key}-${i}-c`)}
          </li>
        ))}
      </Tag>
    );
  };

  const render = (block: Block, i: number, prefix: string): ReactNode => {
    const key = `${prefix}${i}`;
    switch (block.type) {
      case 'heading':
        // Inside the panel, every heading reads as a small section label.
        return <h4 key={key} className="answer-heading">{runs(block.inlines, key)}</h4>;
      case 'para':
        if (answerLine(block.text)) return <Reveal key={key}>{runs(withoutAnswerLabel(block.inlines), key)}</Reveal>;
        return <p key={key}>{runs(block.inlines, key)}</p>;
      case 'list':
        return list(block, key);
      case 'quote':
        return <blockquote key={key}>{block.blocks.map((child, j) => render(child, j, `${key}-`))}</blockquote>;
      case 'code':
        return <pre key={key}><code>{block.code}</code></pre>;
      case 'table':
        return (
          <div key={key} className="answer-table">
            <table>
              <thead><tr>{block.header.map((cell, j) => <th key={j}>{cell}</th>)}</tr></thead>
              <tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      case 'rule':
        return null;
      default:
        return null;
    }
  };

  return <div className="answer-text">{blocks.map((block, i) => render(block, i, 'b'))}</div>;
}

function answerLine(text: string): boolean {
  return /^\s*answer\s*:/i.test(text);
}

function withoutAnswerLabel(inlines: Inline[]): Inline[] {
  const [first, ...rest] = inlines;
  if (!first) return inlines;
  if (first.kind === 'bold' && /^answer:?$/i.test(first.text.trim())) {
    const [next, ...after] = rest;
    if (next && next.kind === 'text') return [{ ...next, text: next.text.replace(/^\s*:?\s*/, '') }, ...after];
    return rest;
  }
  if (first.kind === 'text') return [{ ...first, text: first.text.replace(ANSWER_RE, '') }, ...rest];
  return inlines;
}

function Reveal({ children }: { children: ReactNode }) {
  return (
    <details className="answer-reveal">
      <summary>Show answer</summary>
      <p>{children}</p>
    </details>
  );
}

function Runs({ inlines, keyPrefix, citations, onCite }: { inlines: Inline[]; keyPrefix: string; citations: number; onCite?: (index: number) => void }) {
  if (!onCite || citations <= 0) return <InlineRuns runs={inlines} />;
  return (
    <>
      {inlines.map((run, i) => {
        if (run.kind !== 'text') return <InlineRuns key={i} runs={[run]} />;
        return <Fragment key={i}>{citeLinks(run.text, `${keyPrefix}-${i}`, citations, onCite)}</Fragment>;
      })}
    </>
  );
}

function citeNumbers(source: string): number[] {
  const out: number[] = [];
  for (const part of source.split(/\s*,\s*/)) {
    const [from, to = from] = part.split(/\s*[–-]\s*/).map(Number);
    for (let n = from; n <= Math.min(to, from + 11); n++) if (!out.includes(n)) out.push(n);
  }
  return out;
}

/** Split "[2]" and "[1, 3]" markers into buttons that jump to the matching excerpt. */
export function citeLinks(text: string, keyPrefix: string, citations: number, onCite: (index: number) => void): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  const re = new RegExp(CITE_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const numbers = citeNumbers(match[1]);
    if (numbers.some((n) => n < 1 || n > citations)) continue;
    if (match.index > last) out.push(...autoLink(text.slice(last, match.index), `${keyPrefix}-t${last}`));
    out.push(
      <span key={`${keyPrefix}-c${match.index}`} className="answer-cites">
        {numbers.map((n) => (
          <button type="button" key={n} className="answer-cite" title={`Show excerpt ${n}`} aria-label={`Show excerpt ${n}`} onClick={() => onCite(n - 1)}>
            {n}
          </button>
        ))}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last === 0) return autoLink(text, keyPrefix);
  if (last < text.length) out.push(...autoLink(text.slice(last), `${keyPrefix}-t${last}`));
  return out;
}
