import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { PdfLoadStatus } from './ArticlePane';

export interface PdfSource {
  label: string;
  url: string;
}

/** Where the open-access PDF of a paper can be read, best first. */
export function pdfSources(front: Record<string, string | undefined>): PdfSource[] {
  const out: PdfSource[] = [];
  const pmcid = front.pmcid && /^PMC\d+$/i.test(front.pmcid) ? front.pmcid.toUpperCase() : undefined;
  if (front.pdfurl && /^https:\/\//i.test(front.pdfurl)) out.push({ label: 'Publisher', url: front.pdfurl });
  if (pmcid) {
    out.push({ label: 'Europe PMC', url: `https://europepmc.org/articles/${pmcid}?pdf=render` });
    out.push({ label: 'PubMed Central', url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/pdf/` });
  }
  return out.filter((source, index) => out.findIndex((other) => other.url === source.url) === index);
}

/**
 * The browser's own PDF viewer, for when the app cannot download the PDF to
 * read it itself. Figures, tables, and layout show exactly as published.
 */
export function PdfEmbed({
  sources,
  status,
  onAddPdf,
  onReadText,
  onRetry,
}: {
  sources: PdfSource[];
  status: PdfLoadStatus;
  onAddPdf: () => void;
  onReadText: () => void;
  onRetry?: () => void;
}) {
  const [pick, setPick] = useState(0);
  const source = sources[Math.min(pick, sources.length - 1)];

  return (
    <div className="pdf-embed">
      <div className="pdf-embed-bar">
        <span className="pdf-embed-note">
          {status === 'loading' ? 'Opening the PDF here while it downloads.' : 'Showing the published PDF from its source.'}
        </span>
        {sources.length > 1 && (
          <div className="cite-tabs" role="group" aria-label="PDF source">
            {sources.map((item, index) => (
              <button
                key={item.url}
                type="button"
                className={index === pick ? 'reader-switch-on' : ''}
                aria-pressed={index === pick}
                onClick={() => setPick(index)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
        <a className="btn btn-sm btn-ghost" href={source.url} target="_blank" rel="noreferrer noopener">
          Open in a new tab <ExternalLink size={12} aria-hidden />
        </a>
      </div>
      <iframe key={source.url} className="pdf-embed-frame" src={source.url} title={`PDF from ${source.label}`} referrerPolicy="no-referrer" />
      <p className="pdf-embed-foot">
        Blank or blocked? Try another source above, or{' '}
        <a href={source.url} target="_blank" rel="noreferrer noopener">open it in a new tab</a>.{' '}
        <button type="button" className="link-btn" onClick={onAddPdf}>Add a PDF</button>{' · '}
        <button type="button" className="link-btn" onClick={onReadText}>Read the text</button>
        {status === 'error' && onRetry ? (
          <>
            {' · '}
            <button type="button" className="link-btn" onClick={onRetry}>Try the download again</button>
          </>
        ) : null}
      </p>
    </div>
  );
}
