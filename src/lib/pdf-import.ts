import { buildFrontMatter, citationLine, mineAbbreviations, type PaperConversion, type PaperMeta } from './jats';
import {
  buildLines,
  buildMarkdown,
  findRunningLines,
  liveSkimFromLines,
  median,
  orderColumns,
  type PdfLine,
  type PdfPage,
  type PdfSpan,
} from './pdf-layout';
import type { SkimSection } from './paper-skim';

const MAX_PAGES = 80;

interface TextItemLike {
  str?: string;
  width?: number;
  height?: number;
  transform?: number[];
  fontName?: string;
  hasEOL?: boolean;
}

/**
 * Loaded lazily so the PDF engine never ships in the initial bundle.
 *
 * The legacy build is deliberate: the modern one calls very new platform APIs
 * (`Math.sumPrecise`, `Map.getOrInsertComputed`) that most shipping browsers,
 * including current mobile Safari, do not have yet.
 */
export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjs;
}

function spanFromItem(item: TextItemLike, styles: Record<string, { fontFamily?: string }>, pageHeight: number): PdfSpan | null {
  const text = item.str ?? '';
  if (!text) return null;
  const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
  const scaleY = Math.hypot(transform[2], transform[3]) || item.height || 10;
  const fontName = item.fontName ?? '';
  const family = styles[fontName]?.fontFamily ?? fontName;
  return {
    text,
    x: transform[4] ?? 0,
    // PDF origin is bottom-left; flip so downward reading order sorts ascending.
    y: pageHeight - (transform[5] ?? 0),
    width: item.width ?? text.length * scaleY * 0.5,
    height: scaleY,
    fontName: family,
    bold: /bold|black|heavy|semibold/i.test(family),
    italic: /italic|oblique/i.test(family),
  };
}

export interface PdfExtractionProgress {
  page: number;
  pages: number;
  /** Section gists so far, updated as each page is read. */
  sections: SkimSection[];
}

export interface PdfImportOptions {
  onProgress?: (progress: PdfExtractionProgress) => void;
  signal?: AbortSignal;
  /** Title fallback when the document has no usable metadata. */
  fallbackTitle?: string;
  /** Provenance line written into YAML front matter. */
  sourceNote?: string;
  /** A public archive URL that another device can use to fetch the paper. */
  pdfUrl?: string;
  /** Catalogue metadata for a PDF attached to a known article. */
  knownPaper?: Partial<PaperMeta>;
}

// Rebuild canonical public archive routes from article IDs. Pasted download URLs
// can contain private access tokens in their path, query string, or fragment.
export function publicArchivePdfUrl(url: URL): string | undefined {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return;
  if (url.hostname === 'arxiv.org') {
    const id = url.pathname.match(/^\/(?:abs|pdf)\/((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?)(?:\.pdf)?\/?$/i)?.[1];
    if (id) return `https://arxiv.org/pdf/${id}`;
  }
  if (['europepmc.org', 'pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov'].includes(url.hostname)) {
    const id = url.pathname.match(/^\/(?:pmc\/)?articles?\/(?:PMC\/)?(PMC\d+)(?:\/|$)/i)?.[1];
    if (id) return `https://europepmc.org/articles/${id.toUpperCase()}?pdf=render`;
  }
}

const DOI_IN_TEXT = /\b(10\.\d{4,9}\/[^\s"'<>,;]+)/;

function looksLikeAuthorLine(text: string): boolean {
  const clean = text.trim();
  if (!clean || /^(abstract|introduction|methods|results|discussion)/i.test(clean)) return false;
  return /,/.test(clean) && /^[A-Z]/.test(clean) && clean.split(/,/).length >= 2 && clean.length < 300 && !/\d{4}/.test(clean);
}

/** Guess title and authors from the first page's largest text. */
export function guessFrontMatter(firstPageLines: PdfLine[], fallbackTitle: string): { title: string; authors: string[] } {
  const candidates = firstPageLines.slice(0, 18).filter((line) => line.text.trim().length > 6);
  if (candidates.length === 0) return { title: fallbackTitle, authors: [] };
  const maxSize = Math.max(...candidates.map((line) => line.size));
  const titleLines: string[] = [];
  let titleIndex = -1;
  for (let i = 0; i < candidates.length; i++) {
    const line = candidates[i];
    if (line.size < maxSize * 0.94) continue;
    if (/^(original|research|article|review|report|open access|received|accepted|published|doi|www\.)/i.test(line.text)) continue;
    if (looksLikeAuthorLine(line.text)) continue;
    titleLines.push(line.text.trim());
    titleIndex = i;
    // Titles can wrap onto the next line at the same size, but author lists
    // are often set in that same size and must not become the title.
    const next = candidates[i + 1];
    if (
      next &&
      next.size >= maxSize * 0.94 &&
      !/^(abstract|introduction)/i.test(next.text) &&
      !looksLikeAuthorLine(next.text)
    ) {
      titleLines.push(next.text.trim());
      titleIndex = i + 1;
    }
    break;
  }
  const title = titleLines.join(' ').replace(/\s+/g, ' ').trim() || fallbackTitle;

  const authors: string[] = [];
  for (let i = titleIndex + 1; i < Math.min(candidates.length, titleIndex + 4); i++) {
    const text = candidates[i].text.trim();
    if (/^abstract/i.test(text)) break;
    if (looksLikeAuthorLine(text)) {
      for (const name of text.split(/,| and /i)) {
        const clean = name
          .replace(/[*†‡§¶#0-9]+/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (clean.length >= 3 && /^[A-Z]/.test(clean) && clean.split(/\s+/).length <= 5) authors.push(clean);
      }
      break;
    }
  }
  return { title, authors: authors.slice(0, 25) };
}

/** Extract study markdown from a PDF file entirely in the browser. */
export async function pdfToMarkdown(file: File | ArrayBuffer, options: PdfImportOptions = {}): Promise<PaperConversion & { hasText: boolean }> {
  const pdfjs = await loadPdfjs();
  const data = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  // Copy before handing the bytes to the worker. The worker may detach its view,
  // and the caller still needs the original buffer to show the PDF.
  const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), useSystemFonts: true });
  const doc = await task.promise;

  try {
    const pageCount = Math.min(doc.numPages, MAX_PAGES);
    const pageLines: PdfLine[][] = [];
    const skippedPages: number[] = [];

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      options.signal?.throwIfAborted();
      let page: Awaited<ReturnType<typeof doc.getPage>> | undefined;
      try {
        page = await doc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const styles = (content.styles ?? {}) as Record<string, { fontFamily?: string }>;
        const spans: PdfSpan[] = [];
        for (const item of content.items as TextItemLike[]) {
          const span = spanFromItem(item, styles, viewport.height);
          if (span) spans.push(span);
        }
        const pdfPage: PdfPage = { page: pageNumber, width: viewport.width, height: viewport.height, spans };
        pageLines.push(orderColumns(buildLines(pdfPage), viewport.width));
      } catch (error) {
        options.signal?.throwIfAborted();
        if (error instanceof Error && error.name === 'AbortError') throw error;
        // Keep page numbers aligned when one page has a damaged text stream.
        pageLines.push([]);
        skippedPages.push(pageNumber);
      } finally {
        page?.cleanup();
      }
      options.signal?.throwIfAborted();
      const soFar = pageLines.flat();
      options.onProgress?.({
        page: pageNumber,
        pages: pageCount,
        sections: liveSkimFromLines(soFar),
      });
    }

    const running = findRunningLines(pageLines);
    const bodySize = median(pageLines.flat().map((line) => line.size)) || 10;
    const lines = pageLines.flat().filter((line) => {
      const key = line.text.replace(/\s+/g, ' ').trim().replace(/\d+/g, '#').toLowerCase();
      if (running.has(key)) return false;
      // Drop tiny print (line numbers, side notes) that survives as noise.
      return line.size >= bodySize * 0.62;
    });

    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as {
      Title?: string;
      Author?: string;
      Subject?: string;
      Keywords?: string;
    };

    const fallbackTitle =
      options.fallbackTitle?.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded paper';
    const guessed = guessFrontMatter(pageLines[0] ?? [], fallbackTitle);
    const metaTitle = (info.Title ?? '').trim();
    // Exporters often leave the source filename in the Title field, which is
    // never what the reader means by the paper's title.
    const looksLikeFilename = /\.(pdf|html?|docx?|tex|odt|pages|rtf)$/i.test(metaTitle) || /^[\w-]+$/.test(metaTitle);
    const title =
      metaTitle && metaTitle.length > 8 && !looksLikeFilename && !/^(untitled|microsoft word|pdf)/i.test(metaTitle)
        ? metaTitle
        : guessed.title;

    const allText = lines.map((line) => line.text).join(' ');
    const doi = allText.match(DOI_IN_TEXT)?.[1]?.replace(/[.,;)]+$/, '');
    const pmid = allText.match(/\bPMID:?\s*(\d{4,9})\b/i)?.[1];

    const authors = (info.Author ?? '')
      .split(/[,;]/)
      .map((name) => name.trim())
      .filter((name) => name.length >= 3 && name.length < 60);

    const known = options.knownPaper;
    const meta: PaperMeta = {
      title: known?.title || title.replace(/\s+/g, ' ').trim(),
      authors: known?.authors?.length ? known.authors : authors.length > 0 ? authors : guessed.authors,
      year: known?.year || allText.match(/\b(19|20)\d{2}\b/)?.[0],
      doi: known?.doi || doi,
      pmid: known?.pmid || pmid,
      pmcid: known?.pmcid,
      journal: known?.journal,
      license: known?.license,
      keywords: known?.keywords?.length ? known.keywords : (info.Keywords ?? '')
        .split(/[,;]/)
        .map((word) => word.trim())
        .filter(Boolean)
        .slice(0, 12),
    };

    const built = buildMarkdown(lines);
    const hasText = !!built.markdown.trim();
    const header = [
      buildFrontMatter(meta, {
        source: options.sourceNote ?? `PDF import · ${doc.numPages} page${doc.numPages === 1 ? '' : 's'}`,
        textlayer: hasText ? undefined : skippedPages.length ? 'unreadable' : 'empty',
        pdfurl: options.pdfUrl,
      }),
      `# ${meta.title}`,
      citationLine(meta),
    ];
    if (skippedPages.length) header.push(`> Text extraction failed on ${skippedPages.length === 1 ? 'page' : 'pages'} ${skippedPages.join(', ')}. See the original PDF for those pages.`);
    if (meta.keywords.length > 0) header.push(`_Keywords: ${meta.keywords.join(', ')}._`);
    if (doc.numPages > MAX_PAGES) {
      header.push(`_Only the first ${MAX_PAGES} pages of this ${doc.numPages}-page document were imported._`);
    }

    let body = built.markdown;
    const glossary = body.includes('## Glossary') ? '' : buildGlossary(body);
    if (glossary) {
      // A glossary belongs with the material, ahead of the reference list.
      const refsAt = body.indexOf('\n## References');
      body = refsAt >= 0 ? `${body.slice(0, refsAt)}\n\n${glossary}\n${body.slice(refsAt)}` : `${body}\n\n${glossary}`;
    }

    const markdown =
      [...header, body]
        .filter((part) => part && part.trim())
        .join('\n\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim() + '\n';

    return {
      hasText,
      meta,
      markdown,
      counts: {
        sections: built.counts.sections,
        tables: built.counts.tables,
        figures: built.counts.figures,
        equations: built.counts.equations,
        supplements: 0,
        references: 0,
      },
    };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

function buildGlossary(body: string): string {
  const prose = body
    .split('\n')
    .filter((line) => !line.startsWith('#') && !line.startsWith('|') && !line.startsWith('```'))
    .join(' ');
  const abbreviations = mineAbbreviations(prose);
  if (abbreviations.length < 2) return '';
  return ['## Glossary', abbreviations.join('\n')].join('\n\n');
}
