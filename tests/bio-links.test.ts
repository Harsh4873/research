import { describe, expect, it } from 'vitest';
import { BIO_ID_RE, accessionHref, bioIdHref, resolveHref } from '../src/lib/bio-links';

const matches = (text: string) => [...text.matchAll(new RegExp(BIO_ID_RE.source, 'g'))].map((m) => m[0]);

describe('resolveHref', () => {
  it('keeps absolute links', () => {
    expect(resolveHref('https://example.org/a')).toBe('https://example.org/a');
    expect(resolveHref('mailto:a@b.org')).toBe('mailto:a@b.org');
  });

  it('adds a scheme to www and ftp hosts the archive left bare', () => {
    expect(resolveHref('www.ncbi.nlm.nih.gov/taxonomy/')).toBe('https://www.ncbi.nlm.nih.gov/taxonomy/');
    expect(resolveHref('ftp.ncbi.nlm.nih.gov/sequin')).toBe('https://ftp.ncbi.nlm.nih.gov/sequin');
    expect(resolveHref('submit.ncbi.nlm.nih.gov')).toBe('https://submit.ncbi.nlm.nih.gov');
  });

  it('sends GenBank and RefSeq accessions to NCBI', () => {
    expect(resolveHref('GAAA01000020')).toBe('https://www.ncbi.nlm.nih.gov/nuccore/GAAA01000020');
    expect(resolveHref('AF000001.5')).toBe('https://www.ncbi.nlm.nih.gov/nuccore/AF000001.5');
    expect(resolveHref('AAF14809.1')).toBe('https://www.ncbi.nlm.nih.gov/protein/AAF14809.1');
    expect(resolveHref('NM_000546.6')).toBe('https://www.ncbi.nlm.nih.gov/nuccore/NM_000546.6');
    expect(resolveHref('NP_000537')).toBe('https://www.ncbi.nlm.nih.gov/protein/NP_000537');
  });

  it('turns bare DOIs into doi.org links', () => {
    expect(resolveHref('10.1093/nar/gks1195')).toBe('https://doi.org/10.1093/nar/gks1195');
  });

  it('drops a target it cannot place instead of linking to this site', () => {
    expect(resolveHref('see below')).toBeNull();
    expect(resolveHref('')).toBeNull();
  });
});

describe('bioIdHref', () => {
  it.each([
    ['GO:0005515', 'https://www.ebi.ac.uk/QuickGO/term/GO:0005515'],
    ['Rv0667', 'https://mycobrowser.epfl.ch/genes/Rv0667'],
    ['Rv1908c', 'https://mycobrowser.epfl.ch/genes/Rv1908c'],
    ['EC 2.7.11.1', 'https://www.genome.jp/entry/ec:2.7.11.1'],
    ['PDB 1abc', 'https://www.rcsb.org/structure/1ABC'],
    ['UniProt P04637', 'https://www.uniprot.org/uniprotkb/P04637/entry'],
    ['map00010', 'https://www.kegg.jp/entry/map00010'],
    ['K00844', 'https://www.kegg.jp/entry/K00844'],
    ['rs429358', 'https://www.ncbi.nlm.nih.gov/snp/rs429358'],
    ['PRJNA123456', 'https://www.ncbi.nlm.nih.gov/bioproject/PRJNA123456'],
    ['SRR1234567', 'https://www.ncbi.nlm.nih.gov/sra/SRR1234567'],
    ['GSE12345', 'https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE12345'],
    ['PF00069', 'https://www.ebi.ac.uk/interpro/entry/pfam/PF00069/'],
  ])('links %s', (token, href) => {
    expect(bioIdHref(token)).toBe(href);
  });

  it('rejects a UniProt label with a malformed accession', () => {
    expect(bioIdHref('UniProt 123456')).toBeNull();
  });
});

describe('BIO_ID_RE', () => {
  it('finds identifiers in running text', () => {
    expect(matches('Deleting Rv0667 (rpoB, GO:0003899) changed NM_000546 and rs429358 in PRJNA123456.')).toEqual([
      'Rv0667',
      'GO:0003899',
      'NM_000546',
      'rs429358',
      'PRJNA123456',
    ]);
  });

  it('leaves ordinary numbers, years, and words alone', () => {
    expect(matches('In 2012 we sequenced 120 strains at 37 °C for 48 hours; Table 2 and Figure S3.')).toEqual([]);
  });
});

describe('accessionHref', () => {
  it('only resolves accession shapes', () => {
    expect(accessionHref('hello')).toBeNull();
    expect(accessionHref('P04637')).toBe('https://www.uniprot.org/uniprotkb/P04637/entry');
  });
});
