import { describe, expect, it } from 'vitest';
import { elinkUrl, esummaryUrl, parseDoiSearch, parseElink, parseSummaries } from '../src/lib/related';

describe('related papers', () => {
  it('builds E-utilities requests', () => {
    expect(elinkUrl('23193287')).toBe(
      'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/elink.fcgi?dbfrom=pubmed&db=pubmed&cmd=neighbor&id=23193287&retmode=json',
    );
    expect(esummaryUrl(['1', '2'])).toContain('id=1,2&retmode=json');
  });

  it('reads the three link lists and drops the paper itself', () => {
    const reply = {
      linksets: [
        {
          dbfrom: 'pubmed',
          ids: ['100'],
          linksetdbs: [
            { dbto: 'pubmed', linkname: 'pubmed_pubmed', links: ['100', '201', '202'] },
            { dbto: 'pubmed', linkname: 'pubmed_pubmed_citedin', links: ['301', '302'] },
            { dbto: 'pubmed', linkname: 'pubmed_pubmed_refs', links: ['401'] },
            { dbto: 'pubmed', linkname: 'pubmed_pubmed_reviews', links: ['501'] },
          ],
        },
      ],
    };
    expect(parseElink(reply, '100')).toEqual({ similar: ['201', '202'], citedBy: ['301', '302'], references: ['401'] });
    expect(parseElink({}, '1')).toEqual({ similar: [], citedBy: [], references: [] });
  });

  it('reads summaries in the order asked, with PMC and DOI ids', () => {
    const reply = {
      result: {
        uids: ['2', '1'],
        '1': {
          title: 'First  paper.',
          authors: [{ name: 'Smith J' }, { name: 'Doe A' }, { name: 'Roe B' }, { name: 'Poe C' }],
          source: 'Nature',
          pubdate: '2020 Jan 5',
          articleids: [
            { idtype: 'pubmed', value: '1' },
            { idtype: 'pmc', value: 'PMC123' },
            { idtype: 'doi', value: '10.1/abc' },
          ],
        },
        '2': { title: 'Second paper', authors: [{ name: 'Lee K' }], source: 'Cell', pubdate: '2019' },
        '3': { error: 'cannot get document summary' },
      },
    };
    expect(parseSummaries(reply, ['1', '2', '3'])).toEqual([
      { pmid: '1', title: 'First paper.', authors: 'Smith J, Doe A, Roe B, et al.', journal: 'Nature', year: '2020', pmcid: 'PMC123', doi: '10.1/abc' },
      { pmid: '2', title: 'Second paper', authors: 'Lee K', journal: 'Cell', year: '2019' },
    ]);
  });

  it('accepts a DOI search only when it finds exactly one record', () => {
    expect(parseDoiSearch({ esearchresult: { idlist: ['42'] } })).toBe('42');
    expect(parseDoiSearch({ esearchresult: { idlist: ['42', '43'] } })).toBeNull();
    expect(parseDoiSearch({})).toBeNull();
  });
});
