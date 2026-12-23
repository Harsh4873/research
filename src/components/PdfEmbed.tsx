import { Download, ExternalLink, FileText, RefreshCw, Upload } from 'lucide-react';
import type { PdfLoadStatus } from './ArticlePane';
import { openDataPdfUrl } from '../lib/figure-src';

export interface PdfSource {
  label: string;
  url: string;
  note: string;
}

/**
 * Where the open-access PDF of a paper can be read, best first. Europe PMC
 * leads because it serves the archived PDF straight to the browser; the
 * publisher and PubMed Central often send a cookie or bot wall instead.
 */
export function pdfSources(front: Record<string, string | undefined>): PdfSource[] {
  const out: PdfSource[] = [];
  const pmcid = front.pmcid && /^PMC\d+$/i.test(front.pmcid) ? front.pmcid.toUpperCase() : undefined;
  if (pmcid) {
    out.push({ label: 'Europe PMC', url: `https://europepmc.org/articles/${pmcid}?pdf=render`, note: 'Opens the PDF' });
  }
  const doi = front.doi?.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (doi && /^10\.\d{4,9}\/\S+$/.test(doi)) {
    out.push({ label: 'Publisher', url: `https://doi.org/${doi}`, note: 'The journal’s page' });
  }
  if (front.pdfurl && /^https:\/\//i.test(front.pdfurl)) {
    out.push({ label: 'Full text', url: front.pdfurl, note: 'The link the archive gives' });
  }
  if (pmcid) {
    out.push({ label: 'PubMed Central', url: `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/pdf/`, note: 'NCBI’s copy' });
    out.push({ label: 'PubMed Central', url: openDataPdfUrl(pmcid), note: 'Downloads the file' });
  }
  return out.filter((source, index) => out.findIndex((other) => other.url === source.url) === index);
}

/**
 * Shown when the app cannot download the PDF itself. Journals and archives
 * refuse to be framed inside another site, so the honest path is one click
 * to the published PDF in a new tab, or dropping the downloaded file here,
 * which brings back the in-app viewer with figures, search, and highlights.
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
  const [first, ...rest] = sources;
  if (!first) return null;

  return (
    <div className="pdf-embed">
      <div className="pdf-embed-card">
        <FileText size={28} aria-hidden className="pdf-embed-icon" />
        <h3>{status === 'loading' ? 'Getting the PDF' : 'The PDF opens on its own page'}</h3>
        <p className="pdf-embed-note">
          {status === 'loading'
            ? 'You can open it at the source while you wait.'
            : 'It couldn’t be shown here. Open it at the source, or download it and add the file.'}
        </p>
        <a className="btn btn-primary" href={first.url} target="_blank" rel="noreferrer noopener">
          Open the PDF from {first.label} <ExternalLink size={14} aria-hidden />
        </a>
        {rest.length > 0 && (
          <ul className="pdf-embed-sources" aria-label="Other copies">
            {rest.map((item) => (
              <li key={item.url}>
                <a href={item.url} target="_blank" rel="noreferrer noopener">
                  {item.label} <ExternalLink size={12} aria-hidden />
                </a>
                <span>{item.note}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="pdf-embed-actions">
          <button type="button" className="btn btn-sm" onClick={onAddPdf}>
            <Upload size={14} aria-hidden /> Add the PDF file
          </button>
          {status === 'error' && onRetry ? (
            <button type="button" className="btn btn-sm btn-ghost" onClick={onRetry}>
              <RefreshCw size={14} aria-hidden /> Try again
            </button>
          ) : null}
          <button type="button" className="btn btn-sm btn-ghost" onClick={onReadText}>
            <Download size={14} aria-hidden /> Read the text here
          </button>
        </div>
      </div>
    </div>
  );
}
