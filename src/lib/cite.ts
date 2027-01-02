/**
 * Citations built from the paper's own front matter, so they work offline and
 * for PDFs as well as archive imports. Only fields the paper carries are used.
 */

import { plainTitle } from './paper-set';

export interface CiteFields {
  title?: string;
  authors?: string;
  journal?: string;
  year?: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
}

/** Normalize a DOI string by stripping any doi.org URL prefix and whitespace. */
function cleanDoi(raw?: string): string | undefined {
  const cleaned = raw?.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').trim();
  return cleaned || undefined;
}

/** "Benson DA" / "Benson DA." / "Benson D.A." / "Dennis A. Benson" → { family: "Benson", given: "D. A." }. */
export function splitAuthor(name: string): { family: string; initials: string; given: string } {
  const clean = name.replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  // PubMed style: family name then initials ("Benson DA", "Smith J.", "Benson D.A.").
  const pubmed = clean.match(/^(.+?)\s+([A-Z]{1,4})$/);
  if (pubmed) {
    const initials = pubmed[2].split('').map((c) => `${c}.`).join(' ');
    return { family: pubmed[1], initials, given: initials };
  }
  const dotted = clean.match(/^(.+?)\s+((?:[A-Z]\.\s*){1,3}[A-Z])$/);
  if (dotted) {
    const letters = dotted[2].replace(/[^A-Z]/g, '');
    const initials = letters.split('').map((c) => `${c}.`).join(' ');
    return { family: dotted[1], initials, given: initials };
  }
  const parts = clean.split(' ');
  if (parts.length === 1) return { family: clean, initials: '', given: '' };
  const family = parts[parts.length - 1];
  const givenParts = parts.slice(0, -1);
  const initials = givenParts.map((part) => `${part[0].toUpperCase()}.`).join(' ');
  return { family, initials, given: givenParts.join(' ') };
}

export function authorList(fields: CiteFields): string[] {
  return (fields.authors ?? '')
    .split(/,\s*/)
    .map((name) => name.trim())
    .filter((name) => name && !/^et al\.?$/i.test(name));
}

function sentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  return /[.?!]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** APA 7-style reference. */
export function toApa(fields: CiteFields): string {
  const authors = authorList(fields).map((name) => {
    const { family, initials } = splitAuthor(name);
    return initials ? `${family}, ${initials}` : family;
  });
  let who = '';
  if (authors.length === 1) who = authors[0];
  else if (authors.length === 2) who = `${authors[0]}, & ${authors[1]}`;
  else if (authors.length > 2 && authors.length <= 20) who = `${authors.slice(0, -1).join(', ')}, & ${authors[authors.length - 1]}`;
  else if (authors.length > 20) who = `${authors.slice(0, 19).join(', ')}, … ${authors[authors.length - 1]}`;

  const doi = cleanDoi(fields.doi);
  const parts = [
    who ? sentence(who) : '',
    `(${fields.year || 'n.d.'}).`,
    fields.title ? sentence(plainTitle(fields.title)) : '',
    fields.journal ? sentence(fields.journal) : '',
    doi ? `https://doi.org/${doi}` : fields.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${fields.pmid}/` : '',
  ];
  return parts.filter(Boolean).join(' ');
}

function bibEscape(text: string): string {
  return text.replace(/[\\{}&%$#_~^]/g, (char) => {
    if (char === '\\') return '\\textbackslash{}';
    if (char === '~') return '\\textasciitilde{}';
    if (char === '^') return '\\textasciicircum{}';
    return `\\${char}`;
  });
}

/** Species and gene names are italic in the paper's title, and \textit also keeps BibTeX from lowercasing them. */
function bibTitle(title: string): string {
  return title
    .split(/(\*[^*]+\*|(?<!\w)_[^_]+_(?!\w))/)
    .map((part) => (
      /^\*[^*]+\*$|^_[^_]+_$/.test(part)
        ? `\\textit{${bibEscape(part.slice(1, -1))}}`
        : bibEscape(part)
    ))
    .join('');
}

/** A stable BibTeX key: first author's family name, year, first title word. */
export function bibKey(fields: CiteFields): string {
  const first = authorList(fields)[0];
  const family = first ? splitAuthor(first).family : 'paper';
  const word = plainTitle(fields.title ?? '').match(/[A-Za-z]{4,}/)?.[0] ?? '';
  return `${family}${fields.year ?? ''}${word}`.normalize('NFKD').replace(/[^\w]/g, '').toLowerCase() || 'paper';
}

export function toBibtex(fields: CiteFields, keyOverride?: string): string {
  const authors = authorList(fields).map((name) => {
    const { family, given } = splitAuthor(name);
    return given ? `${family}, ${given}` : family;
  });
  const doi = cleanDoi(fields.doi);
  const entries: Array<[string, string | undefined]> = [
    ['title', fields.title],
    ['author', authors.join(' and ') || undefined],
    ['journal', fields.journal],
    ['year', fields.year],
    ['doi', doi],
    ['pmid', fields.pmid],
    ['pmcid', fields.pmcid],
  ];
  const body = entries
    .filter(([, value]) => value && value.trim())
    .map(([key, value]) => `  ${key} = {${key === 'title' ? bibTitle(value!.trim()) : bibEscape(value!.trim())}}`)
    .join(',\n');
  return `@article{${keyOverride || bibKey(fields)},\n${body}\n}`;
}

/** Generate collision-free BibTeX keys across a list of papers (a, b, c...). */
export function uniqueBibKeys(list: readonly CiteFields[]): string[] {
  const used = new Set<string>();
  return list.map((fields) => {
    const base = bibKey(fields);
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    let attempt = 1;
    while (attempt < 1000) {
      const suffix = attempt <= 26 ? String.fromCharCode(96 + attempt) : String(attempt + 1);
      const candidate = `${base}${suffix}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
      attempt += 1;
    }
    const fallback = `${base}${used.size + 1}`;
    used.add(fallback);
    return fallback;
  });
}

/** Export a collection of citations as a single BibTeX file. */
export function exportBibtex(list: readonly CiteFields[]): string {
  const keys = uniqueBibKeys(list);
  return list.map((fields, index) => toBibtex(fields, keys[index])).join('\n\n') + (list.length ? '\n' : '');
}

/** Export a collection of citations as a single RIS file. */
export function exportRis(list: readonly CiteFields[]): string {
  return list.map((fields) => toRis(fields)).join('\r\n');
}

/** RIS, which Zotero, EndNote, and Mendeley all import. */
export function toRis(fields: CiteFields): string {
  const lines = ['TY  - JOUR'];
  const doi = cleanDoi(fields.doi);
  if (fields.title) lines.push(`TI  - ${plainTitle(fields.title)}`);
  for (const name of authorList(fields)) {
    const { family, given } = splitAuthor(name);
    lines.push(`AU  - ${given ? `${family}, ${given}` : family}`);
  }
  if (fields.journal) lines.push(`JO  - ${fields.journal.trim().replace(/\.$/, '')}`);
  if (fields.year) lines.push(`PY  - ${fields.year}`);
  if (doi) lines.push(`DO  - ${doi}`, `UR  - https://doi.org/${doi}`);
  if (fields.pmid) lines.push(`AN  - PMID:${fields.pmid}`);
  if (fields.pmcid) lines.push(`C2  - ${fields.pmcid}`);
  lines.push('ER  - ');
  return lines.join('\r\n') + '\r\n';
}
