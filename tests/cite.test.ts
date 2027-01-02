import { describe, expect, it } from 'vitest';
import { bibKey, exportBibtex, exportRis, splitAuthor, toApa, toBibtex, toRis, uniqueBibKeys } from '../src/lib/cite';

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
    expect(splitAuthor('Smith J.')).toEqual({ family: 'Smith', initials: 'J.', given: 'J.' });
    expect(splitAuthor('Benson D.A.')).toEqual({ family: 'Benson', initials: 'D. A.', given: 'D. A.' });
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

  it('strips doi.org prefixes and escapes BibTeX special characters', () => {
    const prefixed = {
      ...genbank,
      doi: 'https://dx.doi.org/10.1093/nar/gks1195',
      journal: 'Nucleic Acids Research.',
      title: 'Strain _E. coli_ path\\a ~10^3',
    };
    expect(toApa(prefixed)).toContain('Nucleic Acids Research. https://doi.org/10.1093/nar/gks1195');
    expect(toApa(prefixed)).not.toContain('Research..');
    expect(toRis(prefixed)).toContain('DO  - 10.1093/nar/gks1195');
    expect(toRis(prefixed)).toContain('JO  - Nucleic Acids Research\r\n');
    const bib = toBibtex(prefixed);
    expect(bib).toContain('doi = {10.1093/nar/gks1195}');
    expect(bib).toContain('\\textit{E. coli}');
    expect(bib).toContain('path\\textbackslash{}a');
    expect(bib).toContain('\\textasciitilde{}10\\textasciicircum{}3');
  });

  it('exports collision-free BibTeX and combined RIS lists', () => {
    const a = { title: 'GenBank notes', authors: 'Benson DA', year: '2013', doi: '10.1/a' };
    const b = { title: 'GenBank update', authors: 'Benson DA', year: '2013', doi: '10.1/b' };
    const c = { title: 'GenBanka report', authors: 'Benson DA', year: '2013', doi: '10.1/c' };
    const keys = uniqueBibKeys([a, b, c]);
    expect(new Set(keys).size).toBe(3);
    expect(keys[0]).toBe('benson2013genbank');
    const bibFile = exportBibtex([a, b, c]);
    expect(bibFile).toContain(`@article{${keys[0]},`);
    expect(bibFile).toContain(`@article{${keys[1]},`);
    expect(bibFile).toContain(`@article{${keys[2]},`);
    const risFile = exportRis([a, b]);
    expect(risFile.match(/TY  - JOUR/g)).toHaveLength(2);
    expect(risFile.match(/ER  - /g)).toHaveLength(2);
  });
});
