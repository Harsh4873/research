import { describe, expect, it, vi } from 'vitest';
import { pdfToMarkdown, publicArchivePdfUrl } from '../src/lib/pdf-import';

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, getDocument }));

function mockPdf(getTextContent: (page: number) => Promise<unknown>) {
  const cleanup = vi.fn();
  const destroy = vi.fn().mockResolvedValue(undefined);
  getDocument.mockReturnValue({ promise: Promise.resolve({
    numPages: 2, getMetadata: async () => null, destroy,
    getPage: async (page: number) => ({
      getViewport: () => ({ width: 612, height: 792 }),
      getTextContent: () => getTextContent(page),
      cleanup,
    }),
  }) });
  return { cleanup, destroy };
}

describe('PDF source recovery', () => {
  it('keeps only canonical public archive URLs', () => {
    expect(publicArchivePdfUrl(new URL('https://arxiv.org/pdf/2301.12345v2.pdf?token=omit')))
      .toBe('https://arxiv.org/pdf/2301.12345v2');
    expect(publicArchivePdfUrl(new URL('https://arxiv.org/pdf/hep-th/9901001')))
      .toBe('https://arxiv.org/pdf/hep-th/9901001');
    expect(publicArchivePdfUrl(new URL('https://pmc.ncbi.nlm.nih.gov/articles/PMC1234/pdf/paper.pdf')))
      .toBe('https://europepmc.org/articles/PMC1234?pdf=render');
    for (const url of ['https://example.org/private-token/a.pdf', 'https://arxiv.org/pdf/private-token',
      'https://user:password@arxiv.org/pdf/2301.12345', 'https://arxiv.org.example/pdf/2301.12345']) {
      expect(publicArchivePdfUrl(new URL(url))).toBeUndefined();
    }
  });

  it('continues extracting after a damaged page and stores the public PDF source', async () => {
    const { cleanup } = mockPdf(async page => {
      if (page === 1) throw new Error('damaged text stream');
      return { items: [{ str: 'The readable page contains the results of the study.', width: 300, height: 10, transform: [10, 0, 0, 10, 10, 500] }] };
    });
    const url = 'https://arxiv.org/pdf/2301.12345';
    const paper = await pdfToMarkdown(new ArrayBuffer(1), { pdfUrl: url });
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(paper.hasText).toBe(true);
    expect(paper.markdown).toContain('The readable page');
    expect(paper.markdown).toContain('Text extraction failed on page 1');
    expect(paper.markdown).toContain(url);
  });

  it('stops when a request is cancelled during page extraction', async () => {
    const controller = new AbortController();
    const { cleanup } = mockPdf(async () => {
      controller.abort();
      throw new Error('cancelled worker');
    });
    await expect(pdfToMarkdown(new ArrayBuffer(1), { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
