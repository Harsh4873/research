import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Download,
  Loader2,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppData, StudyMaterial, StudySet } from '../model';
import { masteryPercent } from '../lib/store';
import { isPaperSet, paperSubtitle } from '../lib/paper-set';
import { findExistingPaper, searchPapers } from '../lib/paper-search';
import { parsePaperInput, type PaperId } from '../lib/paper-id';
import { isReferenceFile } from '../lib/reference-file';
import type { PaperConversion } from '../lib/jats';
import type { SkimSection } from '../lib/paper-skim';
import { LiveSkimList } from './PaperViews';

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
  onExport: (set: StudySet) => void;
  /** A paper id to look up as soon as the page opens, from a related-paper link. */
  autoOpen?: string;
  onAutoOpened?: () => void;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; status: string; sections?: SkimSection[] }
  | { kind: 'error'; message: string }
  | { kind: 'bulk'; outcome: BulkOutcome };

const EXAMPLES = [
  { label: 'PMID 23193287', value: '23193287' },
  { label: 'PMC3531190', value: 'PMC3531190' },
  { label: 'A DOI', value: '10.1093/nar/gks1195' },
];

export function ReviewView(props: ReviewViewProps) {
  const { data, materialFor } = props;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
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

  const papers = data.sets.filter((set) => isPaperSet(set.id));
  const busy = phase.kind === 'working';
  const input = parsePaperInput(query);
  const matches = useMemo(() => searchPapers(data.sets, filter), [data.sets, filter]);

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
        message: [err?.message || 'That import failed.', err?.hint].filter(Boolean).join(' '),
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
      setPhase({ kind: 'error', message: 'Enter a PMID, PMCID, DOI, PubMed link, or direct PDF link.' });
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
    setPhase({ kind: 'error', message: `“${file.name}” is not a PDF or a reference list.` });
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
        <h1 className="review-title">
          <BookOpen size={26} aria-hidden /> Papers
        </h1>
        <p className="review-sub">Open a paper to read the original alongside its plain-English guide.</p>
      </section>

      <section className="review-import" aria-label="Import a paper">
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
              placeholder="Paste a PDF link, PubMed link, DOI, or reference list…"
              aria-label="Paper link or identifiers"
              disabled={busy}
              spellCheck={false}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !query.trim()}>
            {busy ? <Loader2 size={16} aria-hidden className="spin" /> : <BookOpenCheck size={16} aria-hidden />}
            {input.kind === 'list' ? `Fetch ${input.ids.length} papers` : 'Open paper'}
          </button>
        </form>

        <div className="review-examples">
          <span>Try:</span>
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
              {example.label}
            </button>
          ))}
        </div>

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
            <strong>Drop a PDF, or a reference list.</strong>
            <span>
              PDFs open on this device. A <code>.docx</code>, <code>.txt</code>, or <code>.csv</code> list is
              scanned for every PMID, PMCID, and DOI in it.{' '}
              <button type="button" className="link-btn" disabled={busy} onClick={() => fileInput.current?.click()}>
                choose a file
              </button>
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
                  Cancel import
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
                  {phase.outcome.drafts.length} paper{phase.outcome.drafts.length === 1 ? '' : 's'} ready
                </h2>
                <p className="review-result-meta">
                  {phase.outcome.drafts.filter((d) => d.fullText).length} with full text ·{' '}
                  {phase.outcome.drafts.filter((d) => !d.fullText).length} abstract only
                  {phase.outcome.failures.length > 0 ? ` · ${phase.outcome.failures.length} failed` : ''}
                </p>
              </div>
            </div>

            <ul className="bulk-list">
              {phase.outcome.drafts.map((item, index) => (
                <li key={index} className="bulk-item">
                  <span className={`bulk-dot ${item.fullText ? 'bulk-dot-full' : 'bulk-dot-partial'}`} aria-hidden />
                  <span className="bulk-title">{item.meta.title}</span>
                  <span className="bulk-meta">
                    {[
                      item.fullText ? 'Full text' : 'Abstract only',
                      item.meta.year,
                      item.meta.pmid ? `PMID ${item.meta.pmid}` : '',
                    ].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
              {phase.outcome.failures.map((failure, index) => (
                <li key={`f${index}`} className="bulk-item bulk-item-failed">
                  <span className="bulk-dot bulk-dot-failed" aria-hidden />
                  <span className="bulk-title">{failure.label}</span>
                  <span className="bulk-meta">Failed · {failure.message}</span>
                </li>
              ))}
            </ul>

            {phase.outcome.failures.length > 0 && phase.outcome.drafts.length > 0 && (
              <p className="review-note">
                Reference lists cite the same paper by PMID, DOI, and PMCID at once. Duplicates were merged, and an
                identifier that did not resolve on its own may still be covered by its paper above.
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
                Discard
              </button>
            </div>
          </div>
        )}

      </section>

      {papers.length > 0 && (
        <section className="sets-section" aria-label="Your papers">
          <div className="library-head">
            <h2 className="section-title">Your papers</h2>
            <div className="review-search-field library-filter">
              <Search size={16} aria-hidden />
              <input
                className="input"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Title, author, journal, PMID…"
                aria-label="Search your papers"
                spellCheck={false}
              />
              {filter && (
                <button type="button" className="find-clear" onClick={() => setFilter('')} aria-label="Clear search">
                  <X size={15} aria-hidden />
                </button>
              )}
            </div>
            {filter.trim() && (
              <p className="find-count">
                {matches.length} of {papers.length} {papers.length === 1 ? 'paper' : 'papers'}
              </p>
            )}
          </div>

          {matches.length === 0 ? (
            <div className="mode-empty">
              <p>Nothing in your library matches “{filter.trim()}”.</p>
              {parsePaperInput(filter).kind !== 'invalid' && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setQuery(filter);
                    importText(filter);
                  }}
                >
                  Fetch it instead <ArrowRight size={15} aria-hidden />
                </button>
              )}
            </div>
          ) : (
            <div className="sets-grid">
              {matches.map(({ set, front, fields, snippet }) => {
                const material = materialFor(set);
                const progress = data.progress[set.id] ?? { cards: {} };
                const ids = [...material.terms.map((t) => t.id), ...material.clozes.map((c) => c.id)];
                const mastery = masteryPercent(progress, ids);
                const subtitle = paperSubtitle(front);
                return (
                  <div key={set.id} className="set-card">
                    <button type="button" className="set-card-main" onClick={() => props.onOpen(set)}>
                      <div className="set-card-title">{set.title}</div>
                      {subtitle && <div className="set-card-sub">{subtitle}</div>}
                      {front.authors && <div className="set-card-authors">{front.authors}</div>}
                      {fields.length > 0 && (
                        <div className="match-fields">
                          {fields.map((field) => (
                            <span key={field} className="match-chip">
                              {field === 'id' ? 'ID' : field === 'text' ? 'in text' : field}
                            </span>
                          ))}
                        </div>
                      )}
                      {snippet && <p className="match-snippet">{snippet}</p>}
                      <div className="set-card-meta">
                        <span className="meta-chip">{material.stats.readingMinutes} min</span>
                        {material.stats.terms > 0 && <span className="meta-chip">{material.stats.terms} terms</span>}
                      </div>
                      {mastery > 0 && (
                        <div className="mastery-row">
                          <div className="mastery-bar">
                            <div className="mastery-fill" style={{ width: `${mastery}%` }} />
                          </div>
                          <span className="mastery-num">{mastery}%</span>
                        </div>
                      )}
                    </button>
                    <div className="set-card-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => props.onExport(set)}
                        aria-label={`Export ${set.title}`}
                        title="Export as JSON"
                      >
                        <Download size={16} aria-hidden />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        onClick={() => props.onDelete(set)}
                        aria-label={`Remove ${set.title}`}
                        title="Remove paper"
                      >
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
