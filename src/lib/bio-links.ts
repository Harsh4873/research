/**
 * Links for the identifiers biology papers are full of: sequence accessions,
 * gene locus tags, ontology terms, pathways, structures, and data deposits.
 *
 * Two jobs:
 * - `resolveHref` repairs link targets the archives publish without a scheme
 *   (`www.ncbi.nlm.nih.gov/…`, a bare `GAAA01000020`). Rendered as-is they
 *   resolve against this site and open a 404.
 * - `BIO_ID_RE` / `bioIdHref` find identifiers written as plain text and send
 *   each to the database that owns it.
 */

const NCBI = 'https://www.ncbi.nlm.nih.gov';

/** RefSeq prefixes whose records are proteins rather than nucleotides. */
const REFSEQ_PROTEIN = new Set(['NP', 'XP', 'WP', 'YP', 'AP']);

const REFSEQ_RE = /^(AC|AP|NC|NG|NM|NP|NR|NT|NW|NZ|WP|XM|XP|XR|YP)_[A-Z]{0,4}\d{5,9}(?:\.\d+)?$/;
const GENBANK_NUC_RE = /^(?:[A-Z]\d{5}|[A-Z]{2}\d{6}|[A-Z]{2}\d{8})(?:\.\d+)?$/;
const GENBANK_WGS_RE = /^[A-Z]{4,6}\d{8,10}(?:\.\d+)?$/;
const GENBANK_PROTEIN_RE = /^[A-Z]{3}\d{5,7}(?:\.\d+)?$/;
const UNIPROT_RE = /^(?:[OPQ]\d[A-Z\d]{3}\d|[A-NR-Z]\d(?:[A-Z][A-Z\d]{2}\d){1,2})$/;

/**
 * Identifiers that are unambiguous in running text. Each alternative needs a
 * prefix or shape that ordinary words and numbers never have, so a sentence
 * like "in 2012 we found 12 strains" links nothing.
 */
export const BIO_ID_RE = new RegExp(
  [
    String.raw`\bGO:\d{7}\b`,
    String.raw`\b(?:NC|NG|NM|NP|NR|NT|NW|NZ|WP|XM|XP|XR|YP)_\d{5,9}(?:\.\d+)?\b`,
    String.raw`\bRv\d{4}[A-Za-z]?\b`,
    String.raw`\bMSMEG_\d{4}\b`,
    String.raw`\bEC\s?\d+\.\d+\.\d+\.(?:\d+|-)`,
    String.raw`\b(?:PDB|pdb)(?:\s*(?:ID|code|entry))?\s*[:#]?\s*\d[A-Za-z\d]{3}\b`,
    String.raw`\b(?:UniProt|UniProtKB|Swiss-Prot)(?:\s*(?:ID|accession))?\s*[:#]?\s*(?:[OPQ]\d[A-Z\d]{3}\d|[A-NR-Z]\d(?:[A-Z][A-Z\d]{2}\d){1,2})\b`,
    String.raw`\bKEGG\s*[:#]?\s*(?:map|ko|hsa|mtu|eco)\d{5}\b`,
    String.raw`\b(?:map|ko)\d{5}\b`,
    String.raw`\bK\d{5}\b`,
    String.raw`\brs\d{3,10}\b`,
    String.raw`\bPRJ(?:NA|EB|DB)\d{3,9}\b`,
    String.raw`\b(?:SRR|SRX|SRP|SRS|ERR|ERX|ERP|DRR|DRX|DRP)\d{5,10}\b`,
    String.raw`\bSAM(?:N|EA|D)\d{5,10}\b`,
    String.raw`\bGS[EM]\d{3,8}\b`,
    String.raw`\bE-[A-Z]{4}-\d{1,6}\b`,
    String.raw`\bPF\d{5}\b`,
    String.raw`\bIPR\d{6}\b`,
    String.raw`\bCHEBI:\d{1,7}\b`,
    String.raw`\bHGNC:\d{1,6}\b`,
  ].join('|'),
  'g',
);

/** Where a recognised identifier lives, or null when the token is not one. */
export function bioIdHref(raw: string): string | null {
  const token = raw.trim().replace(/[.,;:]+$/, '');
  let m: RegExpMatchArray | null;

  if ((m = token.match(/^GO:(\d{7})$/))) return `https://www.ebi.ac.uk/QuickGO/term/GO:${m[1]}`;
  if ((m = token.match(/^Rv\d{4}[A-Za-z]?$/))) return `https://mycobrowser.epfl.ch/genes/${m[0]}`;
  if ((m = token.match(/^MSMEG_\d{4}$/))) return `https://mycobrowser.epfl.ch/genes/${m[0]}`;
  if ((m = token.match(/^EC\s?(\d+\.\d+\.\d+\.(?:\d+|-))$/))) return `https://www.genome.jp/entry/ec:${m[1]}`;
  if ((m = token.match(/^(?:PDB|pdb)(?:\s*(?:ID|code|entry))?\s*[:#]?\s*(\d[A-Za-z\d]{3})$/))) {
    return `https://www.rcsb.org/structure/${m[1].toUpperCase()}`;
  }
  if ((m = token.match(/^(?:UniProt|UniProtKB|Swiss-Prot)(?:\s*(?:ID|accession))?\s*[:#]?\s*([A-Z\d]{6,10})$/))) {
    return UNIPROT_RE.test(m[1]) ? `https://www.uniprot.org/uniprotkb/${m[1]}/entry` : null;
  }
  if ((m = token.match(/^KEGG\s*[:#]?\s*((?:map|ko|hsa|mtu|eco)\d{5})$/))) return `https://www.kegg.jp/entry/${m[1]}`;
  if ((m = token.match(/^(?:map|ko)\d{5}$/))) return `https://www.kegg.jp/entry/${m[0]}`;
  if ((m = token.match(/^K\d{5}$/))) return `https://www.kegg.jp/entry/${m[0]}`;
  if ((m = token.match(/^rs\d{3,10}$/))) return `${NCBI}/snp/${m[0]}`;
  if ((m = token.match(/^PRJ(?:NA|EB|DB)\d{3,9}$/))) return `${NCBI}/bioproject/${m[0]}`;
  if ((m = token.match(/^(?:SRR|SRX|SRP|SRS|ERR|ERX|ERP|DRR|DRX|DRP)\d{5,10}$/))) return `${NCBI}/sra/${m[0]}`;
  if ((m = token.match(/^SAM(?:N|EA|D)\d{5,10}$/))) return `${NCBI}/biosample/${m[0]}`;
  if ((m = token.match(/^GS[EM]\d{3,8}$/))) return `${NCBI}/geo/query/acc.cgi?acc=${m[0]}`;
  if ((m = token.match(/^E-[A-Z]{4}-\d{1,6}$/))) return `https://www.ebi.ac.uk/biostudies/arrayexpress/studies/${m[0]}`;
  if ((m = token.match(/^PF\d{5}$/))) return `https://www.ebi.ac.uk/interpro/entry/pfam/${m[0]}/`;
  if ((m = token.match(/^IPR\d{6}$/))) return `https://www.ebi.ac.uk/interpro/entry/InterPro/${m[0]}/`;
  if ((m = token.match(/^CHEBI:\d{1,7}$/))) return `https://www.ebi.ac.uk/chebi/searchId.do?chebiId=${m[0]}`;
  if ((m = token.match(/^HGNC:\d{1,6}$/))) return `https://www.genenames.org/data/gene-symbol-report/#!/hgnc_id/${m[0]}`;
  if ((m = token.match(REFSEQ_RE))) {
    return `${NCBI}/${REFSEQ_PROTEIN.has(m[1]) ? 'protein' : 'nuccore'}/${token}`;
  }
  return null;
}

/**
 * A link target the archive wrote without a scheme. Accessions are only
 * matched here, where the publisher already marked them as links; in running
 * text a two-letter-six-digit shape is too easy to collide with.
 */
export function accessionHref(raw: string): string | null {
  const token = raw.trim();
  const known = bioIdHref(token);
  if (known) return known;
  if (GENBANK_PROTEIN_RE.test(token)) return `${NCBI}/protein/${token}`;
  // O, P, and Q plus five characters is UniProt's own shape.
  if (/^[OPQ]/.test(token) && UNIPROT_RE.test(token)) return `https://www.uniprot.org/uniprotkb/${token}/entry`;
  if (GENBANK_NUC_RE.test(token) || GENBANK_WGS_RE.test(token)) return `${NCBI}/nuccore/${token}`;
  if (UNIPROT_RE.test(token)) return `https://www.uniprot.org/uniprotkb/${token}/entry`;
  return null;
}

/**
 * Turn whatever a link run carries into an absolute URL, or null when it
 * cannot be made into one (the text then renders without a link rather than
 * as a link to a 404 on this site).
 */
export function resolveHref(raw: string): string | null {
  const href = raw.trim();
  if (!href) return null;
  if (/^(?:https?|mailto):/i.test(href)) return href;
  if (/^ftp:\/\//i.test(href)) return href.replace(/^ftp:\/\/ftp\.ncbi\.nlm\.nih\.gov/i, 'https://ftp.ncbi.nlm.nih.gov');
  // In-page anchors would change this app's hash route; the text stands alone.
  if (/^#/.test(href)) return null;
  if (/^\/\//.test(href)) return `https:${href}`;
  if (/^(?:www\d?|ftp)\.[a-z0-9-]+\.[a-z]/i.test(href)) {
    const url = `https://${href}`;
    return url.replace(/^https:\/\/ftp\.ncbi/i, 'https://ftp.ncbi');
  }
  if (/^10\.\d{4,9}\//.test(href)) return `https://doi.org/${href}`;
  const accession = accessionHref(href);
  if (accession) return accession;
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:org|com|net|edu|gov|int|io|ac\.uk|de|fr|jp|ch|eu)(?:\/\S*)?$/i.test(href)) {
    return `https://${href}`;
  }
  return null;
}
