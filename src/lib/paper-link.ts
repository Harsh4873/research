import { fetchPdfBuffer } from './europepmc';
import { parsePaperId, type PaperId } from './paper-id';

interface LinkedPaper {
  pdf?: ArrayBuffer;
  url: URL;
  id: PaperId | null;
}

/** Publishers commonly identify the article and its original PDF in citation meta tags. */
export async function resolvePaperLink(link: URL): Promise<LinkedPaper> {
  const result: LinkedPaper = { url: link, id: parsePaperId(link.origin + decodeURIComponent(link.pathname)) };
  try {
    const response = await fetch(link, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) return result;
    const bytes = await response.arrayBuffer();
    const decoder = new TextDecoder();
    if (decoder.decode(bytes.slice(0, 5)) === '%PDF-') return { ...result, pdf: bytes };

    // Parse in a detached template. Article markup never enters the reader document.
    const head = decoder.decode(bytes.slice(0, 512 * 1024)).split(/<\/head\s*>/i, 1)[0];
    const template = document.createElement('template');
    template.innerHTML = head;
    const metadata = template.content;
    const value = (name: string) => metadata.querySelector<HTMLMetaElement>(`meta[name="${name}" i]`)?.content;
    const pmid = value('citation_pmid');
    const doi = value('citation_doi') ?? value('dc.identifier');
    result.id = (pmid ? parsePaperId(`PMID ${pmid}`) : null) ?? (doi ? parsePaperId(doi) : null) ?? result.id;
    const pdfLink = value('citation_pdf_url') ?? metadata.querySelector('link[type="application/pdf" i]')?.getAttribute('href');
    if (!pdfLink) return result;
    const url = new URL(pdfLink, response.url || link);
    if (url.protocol !== 'https:' || url.username || url.password || url.href === link.href) return result;
    const pdf = await fetchPdfBuffer(url.href);
    return pdf ? { ...result, pdf, url } : result;
  } catch {
    return result;
  }
}
