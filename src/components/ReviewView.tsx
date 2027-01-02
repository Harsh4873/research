import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { AlertTriangle, ArrowRight, Loader2, Search, Upload, X } from 'lucide-react';
import type { AppData, StudyMaterial, StudySet } from '../model';
import { isPaperSet, paperSubtitle, paperTags, plainTitle } from '../lib/paper-set';
import { findExistingPaper, searchPapers } from '../lib/paper-search';
import { parsePaperInput, type PaperId } from '../lib/paper-id';
import { isReferenceFile } from '../lib/reference-file';
import { exportBibtex, exportRis, type CiteFields } from '../lib/cite';
import { formatReadingProgress, readReadingStates } from '../lib/reading-state';
import type { PaperConversion } from '../lib/jats';
import type { SkimSection } from '../lib/paper-skim';
import { downloadText, LiveSkimList } from './PaperViews';

export interface PaperDraft extends PaperConversion {
  fullText: boolean;
  /** Kept when the import already has the file, so the reader can scroll it. */
  pdf?: ArrayBuffer;
}

export interface BulkOutcome {
  drafts: PaperDraft[];
  failures: Array<{ label: string; message: string }>;
}

export type ImportStatus = (status: string, extras?: { sections?: SkimSection[] }) => void;

interface ReviewViewProps {
  data: AppData;
  materialFor: (set: StudySet) => StudyMaterial;
  onLookup: (source: PaperId | URL, onStatus: ImportStatus) => Promise<PaperDraft>;
  onLookupMany: (ids: PaperId[], onStatus: ImportStatus, signal?: AbortSignal) => Promise<BulkOutcome>;
  onImportPdf: (file: File, onStatus: ImportStatus) => Promise<PaperDraft>;
  onReadReferenceFile: (file: File) => Promise<string>;
  onSave: (draft: PaperDraft) => void;
  onSaveMany: (drafts: PaperDraft[]) => void;
  onOpen: (set: StudySet) => void;
  onDelete: (set: StudySet) => void;
  onBackup: () => void;
  onRestore: (file: File) => void;
  /** A paper id to look up as soon as the page opens, from a related-paper link. */
  autoOpen?: string;
  onAutoOpened?: () => void;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; status: string; sections?: SkimSection[] }
  | { kind: 'error'; message: string }
  | { kind: 'bulk'; outcome: BulkOutcome };

type SortOrder = 'recent' | 'title' | 'year-desc' | 'year-asc';

/** Well-known papers that are free to read in full. */
const EXAMPLES = [
  { label: 'AlphaFold', detail: 'Nature, 2021', value: 'PMC8371605' },
  { label: 'Global burden of antibiotic resistance', detail: 'The Lancet, 2022', value: 'PMC8841637' },
  { label: 'SAMtools', detail: 'Bioinformatics, 2009', value: 'PMC2723002' },
];

export function ReviewView(props: ReviewViewProps) {
  const { data, materialFor } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortOrder>('recent');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const bulkCancelRef = useRef<AbortController | null>(null);
  const [bulkCancel, setBulkCancel] = useState<AbortController | null>(null);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      bulkCancelRef.current?.abort();
    };
  }, []);

  const papers = useMemo(() => data.sets.filter((set) => isPaperSet(set.id)), [data.sets]);
  const busy = phase.kind === 'working';
  const input = parsePaperInput(query);
  const readingStates = useMemo(() => readReadingStates(), [data.sets]);
  const tagsByPaper = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const paper of papers) map.set(paper.id, paperTags(paper.markdown));
    return map;
  }, [papers]);
  const allTags = useMemo(() => {
    const seen = new Map<string, string>();
    for (const tags of tagsByPaper.values()) {
      for (const tag of tags) {
        const key = tag.toLowerCase();
        if (!seen.has(key)) seen.set(key, tag);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  }, [tagsByPaper]);
  const activeTag = selectedTag && allTags.some((tag) => tag.toLowerCase() === selectedTag.toLowerCase())
    ? selectedTag
    : null;
  const matches = useMemo(() => searchPapers(data.sets, filter), [data.sets, filter]);
  const visibleMatches = useMemo(() => {
    const filtered = activeTag
      ? matches.filter((match) =>
          (tagsByPaper.get(match.set.id) ?? []).some((tag) => tag.toLowerCase() === activeTag.toLowerCase()),
        )
      : matches;
    if (sortBy === 'recent') {
      if (filter.trim()) return filtered;
      return [...filtered].sort((a, b) => b.set.updatedAt - a.set.updatedAt);
    }
    if (sortBy === 'title') {
      return [...filtered].sort((a, b) => plainTitle(a.set.title).localeCompare(plainTitle(b.set.title)));
    }
    const yearOf = (raw?: string) => {
      const parsed = Number.parseInt(raw ?? '', 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    };
    return [...filtered].sort((a, b) => {
      const ya = yearOf(a.front.year);
      const yb = yearOf(b.front.year);
      if (ya === null && yb === null) return plainTitle(a.set.title).localeCompare(plainTitle(b.set.title));
      if (ya === null) return 1;
      if (yb === null) return -1;
      return sortBy === 'year-desc' ? yb - ya : ya - yb;
    });
  }, [matches, activeTag, tagsByPaper, sortBy, filter]);
  const isFiltered = Boolean(filter.trim() || activeTag);
  const citationsToExport = (): CiteFields[] =>
    visibleMatches.map(({ set, front }) => ({
      title: front.title || set.title,
      authors: front.authors,
      journal: front.journal,
      year: front.year,
      doi: front.doi,
      pmid: front.pmid,
      pmcid: front.pmcid,
    }));

  const run = async (task: (onStatus: ImportStatus) => Promise<Phase>) => {
    setPhase({ kind: 'working', status: 'Starting…' });
    try {
      setPhase(
        await task((status, extras) => setPhase({ kind: 'working', status, sections: extras?.sections })),
      );
    } catch (error) {
      const err = error as { message?: string; hint?: string };
      setPhase({
        kind: 'error',
        message: [err?.message || 'That didn’t open. Try again.', err?.hint].filter(Boolean).join(' '),
      });
    }
  };

  const openImport = (load: (onStatus: ImportStatus) => Promise<PaperDraft>) =>
    run(async (onStatus) => {
      const draft = await load(onStatus);
      if (mounted.current) props.onSave(draft);
      return { kind: 'idle' };
    });

  const importText = (text: string) => {
    const input = parsePaperInput(text);
    if (input.kind === 'list') {
      const controller = new AbortController();
      bulkCancelRef.current = controller;
      setBulkCancel(controller);
      void run(async (onStatus) => {
        try {
          const outcome = await props.onLookupMany(input.ids, onStatus, controller.signal);
          return { kind: 'bulk', outcome };
        } finally {
          if (bulkCancelRef.current === controller) bulkCancelRef.current = null;
          setBulkCancel((current) => current === controller ? null : current);
        }
      });
      return;
    }
    if (input.kind === 'invalid') {
      setPhase({ kind: 'error', message: 'That doesn’t look like a DOI, a PubMed number or a link to a paper.' });
      return;
    }
    if (input.kind === 'id') {
      const existing = findExistingPaper(data.sets, input.id);
      if (existing) {
        props.onOpen(existing);
        return;
      }
    }
    const source = input.kind === 'id' ? input.id : input.url;
    void openImport((onStatus) => props.onLookup(source, onStatus));
  };

  // A related-paper link lands here with the paper to open.
  useEffect(() => {
    const id = props.autoOpen;
    if (!id) return;
    props.onAutoOpened?.();
    setQuery(id);
    importText(id);
    // Run once per link, not when the handlers change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.autoOpen]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim() || busy) return;
    importText(query);
  };

  const handleFile = (file: File) => {
    if (busy) return;
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      void openImport((onStatus) => props.onImportPdf(file, onStatus));
      return;
    }
    if (isReferenceFile(file.name)) {
      void (async () => {
        setPhase({ kind: 'working', status: `Reading ${file.name}…` });
        try {
          const text = await props.onReadReferenceFile(file);
          if (mounted.current) importText(text);
        } catch (error) {
          setPhase({ kind: 'error', message: (error as Error)?.message ?? `Could not read ${file.name}.` });
        }
      })();
      return;
    }
    setPhase({ kind: 'error', message: `“${file.name}” isn’t a PDF or a reference list.` });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  return (
    <div className="review fade-in">
      <section className="review-hero">
        <h1 className="review-title">{papers.length > 0 ? 'Open a paper' : 'Read a research paper'}</h1>
        {papers.length === 0 && (
          <p className="review-sub">
            See the paper next to a summary, its main findings, its tables and figures, and related papers. Nothing to
            sign up for.
          </p>
        )}
      </section>

      <section className="review-import" aria-label="Open a paper">
        <form className="review-search" onSubmit={submit}>
          <div className="review-search-field">
            <Search size={17} aria-hidden />
            <textarea
              className="input review-input"
              rows={query.includes('\n') || query.length > 90 ? 4 : 1}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !query.includes('\n')) {
                  event.preventDefault();
                  submit(event);
                }
              }}
              placeholder="DOI, PMID or link"
              aria-label="DOI, PubMed number, or a link to a paper"
              disabled={busy}
              spellCheck={false}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !query.trim()}>
            {busy && <Loader2 size={16} aria-hidden className="spin" />}
            {input.kind === 'list' ? `Get ${input.ids.length} papers` : 'Open'}
          </button>
        </form>

        {papers.length === 0 && (<div className="review-examples">
          <span>Or try one of these:</span>
          {EXAMPLES.map((example) => (
            <button
              key={example.value}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                setQuery(example.value);
                importText(example.value);
              }}
            >
              {example.label} <span>{example.detail}</span>
            </button>
          ))}
        </div>)}

        <div
          className={`review-drop ${dragOver ? 'import-dragover' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          <Upload size={18} aria-hidden />
          <div>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}>
              Choose a PDF
            </button>
            <span>
              or drop it here. It stays on your device. A Word, text or CSV reference list works too, and opens every
              paper with a DOI or PubMed number.
            </span>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf,.docx,.txt,.md,.csv,.tsv,.nbib,.ris"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) handleFile(file);
              event.target.value = '';
            }}
          />
        </div>

        {phase.kind === 'working' && (
          <div className="review-working fade-in">
            <div className="review-status">
              <Loader2 size={16} aria-hidden className="spin" />
              <span className="review-status-text" role="status">{phase.status}</span>
              {bulkCancel && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => bulkCancel.abort()}>
                  Stop
                </button>
              )}
            </div>
            {phase.sections && phase.sections.length > 0 && <LiveSkimList sections={phase.sections} />}
          </div>
        )}

        {phase.kind === 'error' && (
          <div className="review-error fade-in" role="alert">
            <AlertTriangle size={16} aria-hidden /> {phase.message}
          </div>
        )}

        {phase.kind === 'bulk' && (
          <div className="review-result fade-in">
            <div className="review-result-head">
              <div>
                <h2 className="review-result-title">
                  Found {phase.outcome.drafts.length} paper{phase.outcome.drafts.length === 1 ? '' : 's'}
                </h2>
                <p className="review-result-meta">
                  {phase.outcome.drafts.filter((d) => d.fullText).length} with full text,{' '}
                  {phase.outcome.drafts.filter((d) => !d.fullText).length} abstract only
                  {phase.outcome.failures.length > 0 ? `, ${phase.outcome.failures.length} not found` : ''}
                </p>
              </div>
            </div>

            <ul className="bulk-list">
              {phase.outcome.drafts.map((item, index) => (
                <li key={index} className="bulk-item">
                  <span className={`bulk-dot ${item.fullText ? 'bulk-dot-full' : 'bulk-dot-partial'}`} aria-hidden />
                  <span className="bulk-title">{plainTitle(item.meta.title)}</span>
                  <span className="bulk-meta">
                    {[
                      item.fullText ? 'Full text' : 'Abstract only',
                      item.meta.year,
                    ].filter(Boolean).join(', ')}
                  </span>
                </li>
              ))}
              {phase.outcome.failures.map((failure, index) => (
                <li key={`f${index}`} className="bulk-item bulk-item-failed">
                  <span className="bulk-dot bulk-dot-failed" aria-hidden />
                  <span className="bulk-title">{failure.label}</span>
                  <span className="bulk-meta">{failure.message}</span>
                </li>
              ))}
            </ul>

            {phase.outcome.failures.length > 0 && phase.outcome.drafts.length > 0 && (
              <p className="review-note">
                A list can name the same paper more than once, so one that wasn’t found may already be above.
              </p>
            )}

            <div className="review-result-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={phase.outcome.drafts.length === 0}
                onClick={() => {
                  props.onSaveMany(phase.outcome.drafts);
                  setPhase({ kind: 'idle' });
                  setQuery('');
                }}
              >
                Add {phase.outcome.drafts.length} paper{phase.outcome.drafts.length === 1 ? '' : 's'}{' '}
                <ArrowRight size={16} aria-hidden />
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhase({ kind: 'idle' })}>
                Cancel
              </button>
            </div>
          </div>
        )}

      </section>

      {papers.length > 0 && (
        <section className="sets-section" aria-label="Your papers">
          <div className="library-head">
            <h2 className="section-title">Your papers</h2>
            <div className="library-controls">
              <div className="review-search-field library-filter">
                <Search size={16} aria-hidden />
                <input
                  className="input"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Search your papers"
                  aria-label="Search your papers"
                  spellCheck={false}
                />
                {filter && (
                  <button type="button" className="find-clear" onClick={() => setFilter('')} aria-label="Clear search">
                    <X size={15} aria-hidden />
                  </button>
                )}
              </div>
              {papers.length > 1 && (
                <label className="library-sort">
                  <span className="sr-only">Sort papers</span>
                  <select value={sortBy} onChange={(event) => setSortBy(event.target.value as SortOrder)}>
                    <option value="recent">{filter.trim() ? 'Best match' : 'Recent'}</option>
                    <option value="title">Title</option>
                    <option value="year-desc">Year (newest)</option>
                    <option value="year-asc">Year (oldest)</option>
                  </select>
                </label>
              )}
            </div>
            {isFiltered && (
              <p className="find-count">
                {visibleMatches.length} {visibleMatches.length === 1 ? 'paper' : 'papers'}
              </p>
            )}
          </div>

          {allTags.length > 0 && (
            <div className="tag-filter-row" role="group" aria-label="Filter by tag">
              <button
                type="button"
                className={`tag-filter-chip ${!activeTag ? 'is-active' : ''}`}
                aria-pressed={!activeTag}
                onClick={() => setSelectedTag(null)}
              >
                All
              </button>
              {allTags.map((tag) => {
                const selected = activeTag?.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`tag-filter-chip ${selected ? 'is-active' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setSelectedTag(selected ? null : tag)}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          )}

          {visibleMatches.length === 0 ? (
            <div className="mode-empty">
              <p>
                {activeTag && !filter.trim()
                  ? `No papers are tagged “${activeTag}”.`
                  : activeTag
                    ? `None of your papers tagged “${activeTag}” mention “${filter.trim()}”.`
                    : `None of your papers mention “${filter.trim()}”.`}
              </p>
              {activeTag && (
                <button type="button" className="btn btn-sm" onClick={() => setSelectedTag(null)}>
                  Clear tag filter
                </button>
              )}
              {!activeTag && parsePaperInput(filter).kind !== 'invalid' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setQuery(filter);
                    importText(filter);
                  }}
                >
                  Open it instead <ArrowRight size={15} aria-hidden />
                </button>
              )}
            </div>
          ) : (
            <div className="sets-grid">
              {visibleMatches.map(({ set, front, fields, snippet }) => {
                const material = materialFor(set);
                const subtitle = paperSubtitle(front);
                const cardTags = tagsByPaper.get(set.id) ?? [];
                const progressLabel = formatReadingProgress(readingStates[set.id]);
                return (
                  <div key={set.id} className="set-card">
                    <button type="button" className="set-card-main" onClick={() => props.onOpen(set)}>
                      <div className="set-card-title">{plainTitle(set.title)}</div>
                      {subtitle && <div className="set-card-sub">{subtitle}</div>}
                      {front.authors && <div className="set-card-authors">{front.authors}</div>}
                      {cardTags.length > 0 && (
                        <div className="card-tags">
                          {cardTags.map((tag) => (
                            <span key={tag} className="card-tag">{tag}</span>
                          ))}
                        </div>
                      )}
                      {fields.length > 0 && (
                        <div className="match-fields">
                          {fields.map((field) => (
                            <span key={field} className="match-chip">
                              {field === 'id' ? 'number' : field === 'text' ? 'in the text' : field}
                            </span>
                          ))}
                        </div>
                      )}
                      {snippet && <p className="match-snippet">{snippet}</p>}
                      <div className="set-card-meta">
                        <span>{material.stats.readingMinutes} min read</span>
                        {progressLabel && <span>{progressLabel}</span>}
                        {/PubMed abstract/i.test(front.source ?? '') && <span>Abstract only</span>}
                      </div>
                    </button>
                    <button
                      type="button"
                      className="link-btn set-card-remove"
                      onClick={() => props.onDelete(set)}
                      aria-label={`Remove ${plainTitle(set.title)}`}
                    >
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section className="library-backup" aria-label="Backup and citations">
        {papers.length > 0 && (
          <p>Clearing this browser’s data deletes your papers and notes. A backup keeps the text and notes, but not the PDF files.</p>
        )}
        <div>
          {papers.length > 0 && (
            <>
              <button type="button" className="btn btn-sm" onClick={props.onBackup}>Download backup</button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={visibleMatches.length === 0}
                onClick={() => downloadText(
                  exportBibtex(citationsToExport()),
                  `papers-${new Date().toLocaleDateString('en-CA')}.bib`,
                  'application/x-bibtex',
                )}
              >
                {isFiltered ? `Save BibTeX (${visibleMatches.length})` : 'Save BibTeX'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={visibleMatches.length === 0}
                onClick={() => downloadText(
                  exportRis(citationsToExport()),
                  `papers-${new Date().toLocaleDateString('en-CA')}.ris`,
                  'application/x-research-info-systems',
                )}
              >
                {isFiltered ? `Save RIS (${visibleMatches.length})` : 'Save RIS'}
              </button>
            </>
          )}
          <button type="button" className={papers.length > 0 ? 'btn btn-sm' : 'link-btn'} onClick={() => restoreInput.current?.click()}>
            Restore a backup
          </button>
          <input
            ref={restoreInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) props.onRestore(file);
              event.target.value = '';
            }}
          />
        </div>
      </section>
    </div>
  );
}
