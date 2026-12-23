import { describe, expect, it } from 'vitest';
import { bibKey, splitAuthor, toApa, toBibtex, toRis } from '../src/lib/cite';

const genbank = {
  title: 'GenBank',
  authors: 'Benson DA, Cavanaugh M, Clark K',
  journal: 'Nucleic Acids Research',
  year: '2013',
  doi: '10.1093/nar/gks1195',
  pmid: '23193287',
  pmcid: 'PMC3531190',
};

describe('splitAuthor', () => {
  it('reads PubMed and full-name styles', () => {
    expect(splitAuthor('Benson DA')).toEqual({ family: 'Benson', initials: 'D. A.', given: 'D. A.' });
    expect(splitAuthor('Dennis A. Benson')).toMatchObject({ family: 'Benson', initials: 'D. A.' });
  });
});

describe('citations', () => {
  it('writes APA', () => {
    expect(toApa(genbank)).toBe(
      'Benson, D. A., Cavanaugh, M., & Clark, K. (2013). GenBank. Nucleic Acids Research. https://doi.org/10.1093/nar/gks1195',
    );
  });

  it('writes BibTeX with a stable key and escaped fields', () => {
    expect(bibKey(genbank)).toBe('benson2013genbank');
    const bib = toBibtex({ ...genbank, title: 'Genes & 50% of R_0' });
    expect(bib).toContain('@article{benson2013genes,');
    expect(bib).toContain('title = {Genes \\& 50\\% of R\\_0}');
    expect(bib).toContain('author = {Benson, D. A. and Cavanaugh, M. and Clark, K.}');
  });

  it('keeps italics out of plain citations and in BibTeX', () => {
    const paper = { ...genbank, title: 'Resistance in *Mycobacterium tuberculosis* from two hospitals' };
    expect(toApa(paper)).toContain('Resistance in Mycobacterium tuberculosis from two hospitals.');
    expect(toRis(paper)).toContain('TI  - Resistance in Mycobacterium tuberculosis from two hospitals');
    expect(toBibtex(paper)).toContain('title = {Resistance in \\textit{Mycobacterium tuberculosis} from two hospitals}');
    expect(bibKey(paper)).toBe('benson2013resistance');
  });

  it('writes RIS', () => {
    const ris = toRis(genbank).split('\r\n');
    expect(ris[0]).toBe('TY  - JOUR');
    expect(ris).toContain('AU  - Benson, D. A.');
    expect(ris).toContain('DO  - 10.1093/nar/gks1195');
    expect(ris.at(-2)).toBe('ER  - ');
  });

  it('copes with missing fields', () => {
    expect(toApa({ title: 'Untitled draft' })).toBe('(n.d.). Untitled draft.');
  });
});
