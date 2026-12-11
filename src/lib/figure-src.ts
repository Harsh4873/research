/**
 * PubMed Central moved its figure files when it rebuilt its site, so the
 * old `/pmc/articles/PMCxxxx/bin/<file>` addresses saved in papers now 404.
 * The same files are published in NCBI's PMC open-data bucket on AWS and,
 * when its renderer is up, by Europe PMC. Try them in that order.
 */
const PMC_BIN_RE = /^https?:\/\/(?:www\.ncbi\.nlm\.nih\.gov\/pmc|pmc\.ncbi\.nlm\.nih\.gov)\/articles\/(PMC\d+)\/bin\/([^/?#]+)$/i;
const OPEN_DATA = 'https://pmc-oa-opendata.s3.amazonaws.com';

export function pmcFigureParts(url: string): { pmcid: string; file: string } | null {
  const match = url.trim().match(PMC_BIN_RE);
  if (!match) return null;
  return { pmcid: match[1].toUpperCase(), file: match[2] };
}

/** Image addresses to try for a figure, best first. Always ends with the original. */
export function figureCandidates(url: string): string[] {
  const parts = pmcFigureParts(url);
  if (!parts) return [url];
  const { pmcid, file } = parts;
  const out = [
    `${OPEN_DATA}/${pmcid}.1/${file}`,
    `${OPEN_DATA}/${pmcid}.2/${file}`,
    `https://europepmc.org/articles/${pmcid}/bin/${file}`,
    url,
  ];
  return out.filter((item, index) => out.indexOf(item) === index);
}

/** Where to send a reader when no copy of the figure loads. */
export function figureFallbackHref(url: string): string {
  const parts = pmcFigureParts(url);
  return parts ? `https://pmc.ncbi.nlm.nih.gov/articles/${parts.pmcid}/` : url;
}

/** A file published with a PMC article (a supplement, say) in the open-data bucket. */
export function openDataFileUrl(pmcid: string, file: string): string {
  return `${OPEN_DATA}/${pmcid.toUpperCase()}.1/${encodeURIComponent(file)}`;
}

/** The archived open-data PDF for a PMC article, which downloads directly. */
export function openDataPdfUrl(pmcid: string): string {
  const id = pmcid.toUpperCase();
  return `${OPEN_DATA}/${id}.1/${id}.1.pdf`;
}
