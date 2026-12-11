import { useEffect, useState } from 'react';
import { ArrowUpRight, ExternalLink, Network, RefreshCw } from 'lucide-react';
import { fetchRelated, type RelatedKind, type RelatedPaper, type RelatedResult } from '../lib/related';
import { NewTabLink } from './Inline';

const KINDS: Array<{ id: RelatedKind; label: string; empty: string }> = [
  { id: 'similar', label: 'Similar', empty: 'PubMed lists no similar articles for this paper.' },
  { id: 'citedBy', label: 'Cited by', empty: 'No papers in PubMed Central cite this one yet.' },
  { id: 'references', label: 'References', empty: 'PubMed has no linked reference list for this paper.' },
];

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'none' }
  | { kind: 'ready'; result: RelatedResult };

/** Opens a paper in the library, importing it first when it is new. */
export function openPaperHash(pmid: string): string {
  return `/papers/open/${encodeURIComponent(pmid)}`;
}

function RelatedRow({ paper }: { paper: RelatedPaper }) {
  return (
    <li className="related-row">
      <div className="related-main">
        <NewTabLink href={`https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`} className="related-title">
          {paper.title}
        </NewTabLink>
        <div className="related-meta">
          {[paper.authors, paper.journal, paper.year].filter(Boolean).join(' · ')}
          {paper.pmcid && <span className="related-badge" title="Free full text in PubMed Central">Full text</span>}
        </div>
      </div>
      <a className="btn btn-sm btn-ghost related-open" href={`#${openPaperHash(paper.pmid)}`} title="Add this paper to your library and open it">
        Open here <ArrowUpRight size={13} aria-hidden />
      </a>
    </li>
  );
}

export function RelatedView({ pmid, doi }: { pmid?: string; doi?: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tab, setTab] = useState<RelatedKind>('similar');
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!pmid && !doi) {
      setState({ kind: 'none' });
      return;
    }
    const controller = new AbortController();
    setState({ kind: 'loading' });
    fetchRelated({ pmid, doi }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result) {
          setState({ kind: 'none' });
          return;
        }
        setState({ kind: 'ready', result });
        // Start on the first list that has papers in it.
        const first = KINDS.find((item) => result.papers[item.id].length > 0);
        if (first) setTab(first.id);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', message: (error as Error)?.message || 'PubMed did not answer.' });
      });
    return () => controller.abort();
  }, [pmid, doi, nonce]);

  if (state.kind === 'none') {
    return (
      <div className="mode-empty">
        <p>Related papers come from PubMed, and this paper has no PubMed record to start from.</p>
      </div>
    );
  }
  if (state.kind === 'loading') {
    return (
      <div className="mode-empty" role="status">
        <p>Finding similar, citing, and cited papers in PubMed…</p>
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="mode-empty" role="alert">
        <p>Could not reach PubMed: {state.message}</p>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setNonce((n) => n + 1)}>
          <RefreshCw size={14} aria-hidden /> Try again
        </button>
      </div>
    );
  }

  const { result } = state;
  const papers = result.papers[tab];
  const total = result.counts[tab];
  const current = KINDS.find((item) => item.id === tab)!;

  return (
    <div className="paper-pane fade-in related-view">
      <section className="pane-section">
        <h2 className="pane-title">
          <Network size={18} aria-hidden /> Related papers
        </h2>
        <div className="cite-tabs related-tabs" role="group" aria-label="Related list">
          {KINDS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'reader-switch-on' : ''}
              aria-pressed={tab === item.id}
              onClick={() => setTab(item.id)}
            >
              {item.label} <span className="related-count">{result.counts[item.id].toLocaleString()}</span>
            </button>
          ))}
        </div>
        {papers.length === 0 ? (
          <p className="pane-note">{current.empty}</p>
        ) : (
          <>
            <ul className="related-list">
              {papers.map((paper) => (
                <RelatedRow key={paper.pmid} paper={paper} />
              ))}
            </ul>
            {total > papers.length && (
              <p className="pane-note">
                Showing {papers.length} of {total.toLocaleString()}.{' '}
                <NewTabLink
                  href={
                    tab === 'similar'
                      ? `https://pubmed.ncbi.nlm.nih.gov/?linkname=pubmed_pubmed&from_uid=${result.pmid}`
                      : tab === 'citedBy'
                        ? `https://pubmed.ncbi.nlm.nih.gov/?linkname=pubmed_pubmed_citedin&from_uid=${result.pmid}`
                        : `https://pubmed.ncbi.nlm.nih.gov/?linkname=pubmed_pubmed_refs&from_uid=${result.pmid}`
                  }
                >
                  See them all on PubMed <ExternalLink size={12} aria-hidden />
                </NewTabLink>
              </p>
            )}
          </>
        )}
        <p className="pane-note">From PubMed's links between records. Citation counts cover papers in PubMed Central.</p>
      </section>
    </div>
  );
}
