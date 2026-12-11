import { useMemo, useState, type ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import type { Inline } from '../model';
import { normalizeKey } from '../lib/extract';
import { BIO_ID_RE, bioIdHref, resolveHref } from '../lib/bio-links';
import { openFigure } from './FigureLightbox';
import { figureCandidates, figureFallbackHref } from '../lib/figure-src';

/** A link that leaves the app. The extra words are for the accessible name only. */
export function NewTabLink({
  href,
  className,
  title,
  children,
}: {
  href: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer noopener" title={title}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

interface InlineRunsProps {
  runs: Inline[];
  /** Normalized keys of known terms; matching bold runs get highlighted. */
  termKeys?: Set<string>;
}

/** DOIs, PubMed ids, and bare URLs written as plain text become links. */
const AUTO_LINK_RE = /(https?:\/\/[^\s<>()[\]]+|\b10\.\d{4,9}\/[^\s<>()[\],;]+|\bPMCID?\s*[:#]?\s*PMC\d+|\bPMC\d+\b|\bPMID\s*[:#]?\s*\d{1,9}\b)/gi;

function hrefFor(token: string): string | null {
  const text = token.trim().replace(/[.,;]+$/, '');
  if (/^https?:\/\//i.test(text)) return text;
  if (/^10\.\d{4,9}\//.test(text)) return `https://doi.org/${text}`;
  const pmc = text.match(/PMC(\d+)/i);
  if (pmc) return `https://www.ncbi.nlm.nih.gov/pmc/articles/PMC${pmc[1]}/`;
  const pmid = text.match(/PMID\s*[:#]?\s*(\d{1,9})/i);
  if (pmid) return `https://pubmed.ncbi.nlm.nih.gov/${pmid[1]}/`;
  return null;
}

/** Gene, sequence, ontology, and data identifiers in a plain run. Case matters here. */
function bioLink(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  const re = new RegExp(BIO_ID_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const href = bioIdHref(match[0]);
    if (!href) continue;
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(
      <NewTabLink key={`${keyPrefix}-b${match.index}`} href={href} className="bio-link" title="Open in its database">
        {match[0]}
      </NewTabLink>,
    );
    last = match.index + match[0].length;
  }
  if (out.length === 0) return [text];
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function autoLink(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(AUTO_LINK_RE.source, 'gi');

  const plain = (from: number, to: number) => {
    if (to > from) out.push(...bioLink(text.slice(from, to), `${keyPrefix}-${from}`));
  };

  while ((match = re.exec(text))) {
    const href = hrefFor(match[0]);
    if (!href) continue;
    plain(last, match.index);
    // Trailing punctuation belongs to the sentence, not the link.
    const trailing = match[0].match(/[.,;]+$/)?.[0] ?? '';
    const label = trailing ? match[0].slice(0, -trailing.length) : match[0];
    out.push(
      <NewTabLink key={`${keyPrefix}-${match.index}`} href={href}>
        {label}
      </NewTabLink>,
    );
    if (trailing) out.push(trailing);
    last = match.index + match[0].length;
  }
  plain(last, text.length);
  return out.length === 0 ? [text] : out;
}

/**
 * A figure from the publisher. Papers are read offline as often as online and
 * publishers move their artwork, so a figure that will not load degrades to the
 * link rather than to a broken image.
 */
export function PaperImage({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  const candidates = useMemo(() => figureCandidates(src), [src]);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const current = candidates[attempt];

  if (!current) {
    return (
      <span className="figure-fallback">
        <ImageOff size={15} aria-hidden />
        <NewTabLink href={figureFallbackHref(src)}>
          {alt ? `${alt}: open the image` : 'Open the image'}
        </NewTabLink>
      </span>
    );
  }

  return (
    <span className="figure-wrap" data-loaded={loaded}>
      <button type="button" className="figure-open" onClick={() => openFigure(current, caption || alt)} title="View this figure larger">
        <img
          key={current}
          src={current}
          alt={alt}
          loading="lazy"
          data-figure=""
          data-caption={caption || alt}
          onLoad={() => setLoaded(true)}
          onError={() => setAttempt((n) => n + 1)}
        />
        <span className="sr-only">View this figure larger</span>
      </button>
    </span>
  );
}

/** A small figure image that walks the same fallbacks as PaperImage. */
export function FigureThumbImage({ src, alt, caption, onSource }: { src: string; alt: string; caption: string; onSource?: (url: string) => void }) {
  const candidates = useMemo(() => figureCandidates(src), [src]);
  const [attempt, setAttempt] = useState(0);
  const current = candidates[attempt];
  if (!current) return <ImageOff size={18} aria-hidden />;
  return (
    <img
      key={current}
      src={current}
      alt={alt}
      loading="lazy"
      data-figure=""
      data-caption={caption}
      onLoad={() => onSource?.(current)}
      onError={() => setAttempt((n) => n + 1)}
    />
  );
}

export function InlineRuns({ runs, termKeys }: InlineRunsProps) {
  return (
    <>
      {runs.map((run, i) => {
        switch (run.kind) {
          case 'bold': {
            const known = termKeys?.has(normalizeKey(run.text));
            return (
              <strong key={i} className={known ? 'term-mark' : undefined}>
                {run.text}
              </strong>
            );
          }
          case 'italic':
            return <em key={i}>{autoLink(run.text, `i${i}`)}</em>;
          case 'code':
            return <code key={i}>{run.text}</code>;
          case 'link': {
            // Archives publish some targets without a scheme; resolve them or show plain text.
            const href = resolveHref(run.href);
            if (!href) return <span key={i}>{run.text}</span>;
            return (
              <NewTabLink key={i} href={href}>
                {run.text}
              </NewTabLink>
            );
          }
          case 'image':
            return <PaperImage key={i} src={run.href} alt={run.text} />;
          default:
            return <span key={i}>{autoLink(run.text, `t${i}`)}</span>;
        }
      })}
    </>
  );
}
