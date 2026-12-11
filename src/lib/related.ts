/**
 * Papers around this one, from NCBI's own links between PubMed records:
 * PubMed's "similar articles", the papers that cite it, and its reference list.
 * E-utilities answer browsers directly, so this needs no server and no key.
 */

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

export type RelatedKind = 'similar' | 'citedBy' | 'references';

export interface RelatedLinks {
  similar: string[];
  citedBy: string[];
  references: string[];
}

export interface RelatedPaper {
  pmid: string;
  title: string;
  authors: string;
  journal: string;
  year: string;
  pmcid?: string;
  doi?: string;
}

export const RELATED_LIMIT = 20;

export function elinkUrl(pmid: string): string {
  return `${EUTILS}/elink.fcgi?dbfrom=pubmed&db=pubmed&cmd=neighbor&id=${encodeURIComponent(pmid)}&retmode=json`;
}

export function esummaryUrl(pmids: string[]): string {
  return `${EUTILS}/esummary.fcgi?db=pubmed&id=${pmids.map(encodeURIComponent).join(',')}&retmode=json`;
}

/** Finds the PubMed record for a DOI, for papers saved without a PMID. */
export function doiSearchUrl(doi: string): string {
  return `${EUTILS}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(`${doi}[doi]`)}&retmode=json`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(asRecord(item).id ?? item)).filter((id) => /^\d+$/.test(id)) : [];
}

/** Reads the three link lists from an elink reply. The paper itself is never its own neighbour. */
export function parseElink(json: unknown, self = ''): RelatedLinks {
  const links: RelatedLinks = { similar: [], citedBy: [], references: [] };
  const linksets = asRecord(json).linksets;
  if (!Array.isArray(linksets)) return links;
  for (const linkset of linksets) {
    const dbs = asRecord(linkset).linksetdbs;
    if (!Array.isArray(dbs)) continue;
    for (const db of dbs) {
      const record = asRecord(db);
      const name = String(record.linkname ?? '');
      const list = ids(record.links).filter((id) => id !== self);
      if (name === 'pubmed_pubmed') links.similar = list;
      else if (name === 'pubmed_pubmed_citedin') links.citedBy = list;
      else if (name === 'pubmed_pubmed_refs') links.references = list;
    }
  }
  return links;
}

export function parseDoiSearch(json: unknown): string | null {
  const list = asRecord(asRecord(json).esearchresult).idlist;
  return Array.isArray(list) && list.length === 1 && /^\d+$/.test(String(list[0])) ? String(list[0]) : null;
}

function shortAuthors(value: unknown): string {
  if (!Array.isArray(value)) return '';
  const names = value.map((author) => String(asRecord(author).name ?? '')).filter(Boolean);
  if (names.length <= 3) return names.join(', ');
  return `${names.slice(0, 3).join(', ')}, et al.`;
}

/** Reads esummary records in the order the ids were asked for. */
export function parseSummaries(json: unknown, order: string[]): RelatedPaper[] {
  const result = asRecord(asRecord(json).result);
  const out: RelatedPaper[] = [];
  for (const pmid of order) {
    const doc = asRecord(result[pmid]);
    const title = String(doc.title ?? '').replace(/\s+/g, ' ').trim();
    if (!title || doc.error) continue;
    const articleIds = Array.isArray(doc.articleids) ? doc.articleids.map(asRecord) : [];
    const find = (type: string) => articleIds.find((item) => item.idtype === type)?.value;
    const pmcid = String(find('pmc') ?? '').match(/PMC\d+/)?.[0];
    const doi = find('doi');
    out.push({
      pmid,
      title,
      authors: shortAuthors(doc.authors),
      journal: String(doc.source ?? doc.fulljournalname ?? ''),
      year: String(doc.pubdate ?? doc.sortpubdate ?? '').match(/\d{4}/)?.[0] ?? '',
      ...(pmcid ? { pmcid } : {}),
      ...(doi ? { doi: String(doi) } : {}),
    });
  }
  return out;
}

async function json(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`PubMed replied ${response.status}.`);
  return response.json();
}

export interface RelatedResult {
  pmid: string;
  counts: Record<RelatedKind, number>;
  papers: Record<RelatedKind, RelatedPaper[]>;
}

/** Looks up the three lists and the first {@link RELATED_LIMIT} papers of each in two or three requests. */
export async function fetchRelated(front: { pmid?: string; doi?: string }, signal?: AbortSignal): Promise<RelatedResult | null> {
  let pmid = front.pmid && /^\d+$/.test(front.pmid) ? front.pmid : null;
  if (!pmid && front.doi) pmid = parseDoiSearch(await json(doiSearchUrl(front.doi), signal));
  if (!pmid) return null;

  const links = parseElink(await json(elinkUrl(pmid), signal), pmid);
  const pick: Record<RelatedKind, string[]> = {
    similar: links.similar.slice(0, RELATED_LIMIT),
    // Newest citing papers first; PubMed lists ids oldest first.
    citedBy: [...links.citedBy].sort((a, b) => Number(b) - Number(a)).slice(0, RELATED_LIMIT),
    references: links.references.slice(0, RELATED_LIMIT),
  };
  const wanted = [...new Set([...pick.similar, ...pick.citedBy, ...pick.references])];
  const summaries = wanted.length ? parseSummaries(await json(esummaryUrl(wanted), signal), wanted) : [];
  const byId = new Map(summaries.map((paper) => [paper.pmid, paper]));
  const papersFor = (list: string[]) => list.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));

  return {
    pmid,
    counts: { similar: links.similar.length, citedBy: links.citedBy.length, references: links.references.length },
    papers: { similar: papersFor(pick.similar), citedBy: papersFor(pick.citedBy), references: papersFor(pick.references) },
  };
}
