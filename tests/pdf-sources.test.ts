import { describe, expect, it } from 'vitest';
import { pdfSources } from '../src/components/PdfEmbed';

describe('pdfSources', () => {
  it('puts the Europe PMC copy first, then the publisher, then PubMed Central', () => {
    const list = pdfSources({ pmcid: 'pmc123', pdfurl: 'https://journal.example/paper.pdf' });
    expect(list.map((item) => item.label)).toEqual(['Europe PMC', 'Publisher', 'PubMed Central', 'PMC open data']);
    expect(list[0].url).toBe('https://europepmc.org/articles/PMC123?pdf=render');
  });

  it('skips insecure publisher links and works without a PMC id', () => {
    expect(pdfSources({ pdfurl: 'http://journal.example/paper.pdf' })).toEqual([]);
    expect(pdfSources({ pdfurl: 'https://journal.example/paper.pdf' }).map((item) => item.label)).toEqual(['Publisher']);
  });
});
