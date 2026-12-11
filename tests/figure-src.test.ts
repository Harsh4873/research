import { describe, expect, it } from 'vitest';
import { figureCandidates, figureFallbackHref, openDataPdfUrl } from '../src/lib/figure-src';

describe('figureCandidates', () => {
  it('tries the PMC open-data copy first, then Europe PMC, then the saved address', () => {
    const old = 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7095418/bin/41586_2020_2012_Fig1_HTML.jpg';
    expect(figureCandidates(old)).toEqual([
      'https://pmc-oa-opendata.s3.amazonaws.com/PMC7095418.1/41586_2020_2012_Fig1_HTML.jpg',
      'https://pmc-oa-opendata.s3.amazonaws.com/PMC7095418.2/41586_2020_2012_Fig1_HTML.jpg',
      'https://europepmc.org/articles/PMC7095418/bin/41586_2020_2012_Fig1_HTML.jpg',
      old,
    ]);
    expect(figureFallbackHref(old)).toBe('https://pmc.ncbi.nlm.nih.gov/articles/PMC7095418/');
  });

  it('leaves other images alone', () => {
    const other = 'https://journal.example/fig1.png';
    expect(figureCandidates(other)).toEqual([other]);
    expect(figureFallbackHref(other)).toBe(other);
  });

  it('builds the open-data PDF address', () => {
    expect(openDataPdfUrl('pmc123')).toBe('https://pmc-oa-opendata.s3.amazonaws.com/PMC123.1/PMC123.1.pdf');
  });
});
