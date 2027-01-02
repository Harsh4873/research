import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  Highlighter,
  NotebookPen,
  Plus,
  Quote,
  Search,
  Table2,
  X,
  Zap,
  Network,
} from 'lucide-react';
import type { Mode, StudyMaterial, StudySet } from '../model';
import { paperSubtitle, paperTags, plainTitle } from '../lib/paper-set';
import type { ReadingPrefs } from '../lib/reading-prefs';
import { PaperGuide } from './PaperGuide';
import type { GuidePassage } from '../lib/paper-guide';
import { NotesView } from './NotesView';
import { ClaimsView, DataView, FindView, SkimView } from './PaperViews';
import { ArticlePane, type PdfLoadStatus } from './ArticlePane';
import { NewTabLink } from './Inline';
import { PdfPane, type LocateRequest } from './PdfPane';
import { PdfEmbed, pdfSources } from './PdfEmbed';
import { CitePanel } from './CitePanel';
import { RelatedView } from './RelatedView';
import { SideResizer, useSideWidth } from './SideResizer';
import { MoreMenu } from './MoreMenu';
import { downloadText } from './PaperViews';

const TABS: { mode: Mode; label: string; icon: typeof BookOpen }[] = [
  { mode: 'skim', label: 'Summary', icon: Zap },
  { mode: 'claims', label: 'Findings', icon: Quote },
  { mode: 'data', label: 'Tables and figures', icon: Table2 },
  { mode: 'find', label: 'Search', icon: Search },
  { mode: 'related', label: 'Related', icon: Network },
  { mode: 'notes', label: 'Notes', icon: BookOpen },
  { mode: 'explain', label: 'Explain', icon: NotebookPen },
];

export function PaperReader({
  set,
  material,
  mode,
  onNavigate,
  onBack,
  backLabel,
  onSaveMarkdown,
  onAddNote,
  onUpdateNote,
  onRemoveNote,
  onSaveTags,
  onDelete,
  onRefresh,
  pdfBytes,
  pdfStatus,
  onAttachPdf,
  onRetryPdf,
  prefs,
  onPrefsChange,
}: {
  set: StudySet;
  material: StudyMaterial;
  mode: Mode;
  onNavigate: (mode: Mode) => void;
  onBack: () => void;
  backLabel: string;
  onSaveMarkdown: (markdown: string) => void;
  onAddNote: (note: string) => void;
  onUpdateNote?: (index: number, note: string) => void;
  onRemoveNote: (index: number) => void;
  onSaveTags?: (tags: string[]) => void;
  onDelete: () => void;
  onRefresh?: (set: StudySet) => Promise<string>;
  pdfBytes: ArrayBuffer | null;
  pdfStatus: PdfLoadStatus;
  onAttachPdf: (file: File) => void;
  onRetryPdf?: () => void;
  prefs?: ReadingPrefs;
  onPrefsChange?: (patch: Partial<ReadingPrefs>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(set.markdown);
  const [editorBase, setEditorBase] = useState(set.markdown);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [locate, setLocate] = useState<LocateRequest | null>(null);
  const [pane, setPane] = useState<'doc' | 'tools'>('doc');
  const [preferredFormat, setFormat] = useState<'auto' | 'text' | 'pdf'>('auto');
  const format = preferredFormat === 'auto' ? (pdfStatus === 'ready' && pdfBytes ? 'pdf' : 'text') : preferredFormat;
  const docRef = useRef<HTMLElement>(null);
  const readerRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const { width: sideWidth, total: readerWidth, setChosen: setSideWidth } = useSideWidth(readerRef);
  const [highlight, setHighlight] = useState<GuidePassage | null>(null);
  const [citing, setCiting] = useState(false);
  const [selected, setSelected] = useState<GuidePassage | null>(null);
  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const tagInputRef = useRef<HTMLInputElement>(null);
  const tags = paperTags(set.markdown);

  useEffect(() => {
    if (addingTag) tagInputRef.current?.focus();
  }, [addingTag]);

  const submitTag = (event: FormEvent) => {
    event.preventDefault();
    if (!onSaveTags) return;
    const additions = tagDraft.split(',').map((part) => part.trim()).filter(Boolean);
    if (additions.length > 0) {
      onSaveTags([...tags, ...additions]);
    }
    setTagDraft('');
    setAddingTag(false);
  };

  useEffect(() => {
    const capture = () => {
      const selection = window.getSelection();
      const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
      const region = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.article, .pdf-text-layer');
      if (!range || !docRef.current?.contains(range.commonAncestorContainer) || !region(range.startContainer) || !region(range.endContainer)) {
        setHighlight(null);
        return;
      }
      const text = selection?.toString().replace(/\s+/g, ' ').trim() ?? '';
      const page = region(range.startContainer)?.closest<HTMLElement>('[data-page]')?.dataset.page;
      setHighlight(text ? { id: 'selection', section: page ? `Selected text, page ${page}` : 'Selected text', text } : null);
    };
    document.addEventListener('selectionchange', capture);
    return () => document.removeEventListener('selectionchange', capture);
  }, []);
  const fileRef = useRef<HTMLInputElement>(null);

  const front = material.doc.meta ?? {};
  const subtitle = paperSubtitle(front);
  const publisherPdf = front.pdfurl && /^https:\/\//i.test(front.pdfurl) ? front.pdfurl :
    front.pmcid && /^PMC\d+$/i.test(front.pmcid) ? `https://europepmc.org/articles/${front.pmcid}?pdf=render` : undefined;
  const embedSources = pdfSources(front);
  const active = TABS.some((tab) => tab.mode === mode) ? mode : 'skim';
  const abstractOnly = /PubMed abstract/i.test(front.source ?? '');

  const jump = (text: string, reveal = true) => {
    setLocate({ text, id: Date.now() });
    if (reveal) setPane('doc');
  };

  const chooseFormat = (next: 'text' | 'pdf') => {
    setFormat(next);
  };

  const showPdf = format === 'pdf' && pdfStatus === 'ready' && pdfBytes;
  const editorStale = editing && set.markdown !== editorBase;

  return (
    <div ref={readerRef} className="paper-reader" data-pane={pane}
      style={sideWidth ? ({ '--side-width': `${sideWidth}px` } as CSSProperties) : undefined}>
      <section ref={docRef} className="reader-doc" aria-label="Paper">
        <div className="reader-doc-bar">
          <button type="button" className="btn btn-ghost btn-sm reader-doc-back" onClick={onBack}>
            <ArrowLeft size={16} aria-hidden /> {backLabel}
          </button>
          <div className="reader-format" role="group" aria-label="Paper format">
            <button type="button" className={format === 'pdf' ? 'reader-switch-on' : ''} aria-pressed={format === 'pdf'} onClick={() => chooseFormat('pdf')}>
              Original PDF
            </button>
            <button type="button" className={format === 'text' ? 'reader-switch-on' : ''} aria-pressed={format === 'text'} onClick={() => chooseFormat('text')}>
              Article text
            </button>
          </div>
          {highlight && (
            <button type="button" className="btn btn-primary btn-sm" disabled={highlight.text.length > 12000}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setSelected(highlight);
                onNavigate('explain');
                setPane('tools');
              }}>
              <Highlighter size={14} aria-hidden /> {highlight.text.length > 12000 ? 'That’s too much text' : 'Explain selection'}
            </button>
          )}
        </div>
        <div className="reader-switch" role="group" aria-label="Show">
          <button type="button" className={pane === 'doc' ? 'reader-switch-on' : ''} aria-pressed={pane === 'doc'} onClick={() => setPane('doc')}>
            Paper
          </button>
          <button type="button" className={pane === 'tools' ? 'reader-switch-on' : ''} aria-pressed={pane === 'tools'} onClick={() => setPane('tools')}>
            Summary and tools
          </button>
        </div>
        {showPdf ? (
          <PdfPane
            bytes={pdfBytes}
            locate={locate}
            setId={set.id}
            zoom={prefs?.pdfZoom ?? 1}
            onZoomChange={onPrefsChange ? (pdfZoom) => onPrefsChange({ pdfZoom }) : undefined}
          />
        ) : format === 'pdf' && (pdfStatus === 'error' || pdfStatus === 'missing') && embedSources.length > 0 ? (
          <PdfEmbed
            sources={embedSources}
            status={pdfStatus}
            onAddPdf={() => fileRef.current?.click()}
            onReadText={() => chooseFormat('text')}
            onRetry={onRetryPdf}
          />
        ) : format === 'pdf' ? (
          <div className="doc-status">
            <p>
              {pdfStatus === 'error'
                ? 'The PDF could not be downloaded.'
                : pdfStatus === 'missing'
                  ? 'There’s no PDF for this paper yet.'
                  : 'Opening the PDF…'}
            </p>
            <p>
              <button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>Add the PDF</button>{' or '}
              <button type="button" className="link-btn" onClick={() => chooseFormat('text')}>
                read the text
              </button>
              {pdfStatus === 'error' && onRetryPdf ? (
                <>
                  {' '}
                  <button type="button" className="link-btn" onClick={onRetryPdf}>
                    Try again
                  </button>
                </>
              ) : null}
            </p>
          </div>
        ) : (
          <ArticlePane
            doc={material.doc}
            locate={locate}
            status={pdfStatus}
            onFile={(file) => { setFormat('auto'); onAttachPdf(file); }}
            onRetry={onRetryPdf}
            setId={set.id}
            prefs={prefs}
            onPrefsChange={onPrefsChange}
          />
        )}
      </section>

      <aside ref={sideRef} className="reader-side" aria-label="Paper tools">
        <SideResizer side={sideRef} reader={readerRef} total={readerWidth} width={sideWidth} onChange={setSideWidth} />
        <div className="reader-side-head">
          <div className="reader-side-row">
            <button type="button" className="btn btn-ghost btn-sm back-link" onClick={onBack}>
              <ArrowLeft size={16} aria-hidden /> {backLabel}
            </button>
            <div className="set-actions">
              <button
                type="button"
                className={`btn btn-sm ${citing ? 'btn-on' : ''}`}
                aria-expanded={citing}
                onClick={() => setCiting((value) => !value)}
              >
                Cite
              </button>
              <MoreMenu
                items={[
                  { label: pdfBytes ? 'Replace the PDF' : 'Add the PDF', onSelect: () => fileRef.current?.click() },
                  ...(onRefresh && (front.pmcid || front.pmid || front.doi)
                    ? [{
                        label: refreshing ? 'Checking…' : abstractOnly ? 'Look for the full text' : 'Check for a newer copy',
                        disabled: refreshing,
                        onSelect: async () => {
                          setRefreshing(true);
                          try {
                            setRefreshNote(await onRefresh(set));
                          } finally {
                            setRefreshing(false);
                          }
                        },
                      }]
                    : []),
                  {
                    label: 'Download the text',
                    onSelect: () => downloadText(
                      set.markdown.replace(/^---\n[\s\S]*?\n---\n+/, ''),
                      `${plainTitle(set.title).replace(/[^\w-]+/g, '-').slice(0, 80) || 'paper'}.md`,
                      'text/markdown',
                    ),
                  },
                  {
                    label: 'Edit the text',
                    onSelect: () => {
                      setDraft(set.markdown);
                      setEditorBase(set.markdown);
                      setEditing(true);
                    },
                  },
                  { label: 'Remove this paper', danger: true, onSelect: onDelete },
                ]}
              />
            </div>
          </div>
          <h1 className="reader-title">{plainTitle(set.title)}</h1>
          <div className="reader-meta">
            {front.textlayer === 'empty' && <span>Scanned PDF, so its text can’t be read</span>}
            {subtitle && <span>{subtitle}</span>}
            {publisherPdf && <NewTabLink href={publisherPdf}>PDF <ExternalLink size={11} aria-hidden /></NewTabLink>}
            {front.doi && (
              <NewTabLink href={`https://doi.org/${front.doi}`}>
                DOI <ExternalLink size={11} aria-hidden />
              </NewTabLink>
            )}
            {front.pmid && (
              <NewTabLink href={`https://pubmed.ncbi.nlm.nih.gov/${front.pmid}/`}>
                PubMed <ExternalLink size={11} aria-hidden />
              </NewTabLink>
            )}
            {front.pmcid && (
              <NewTabLink href={`https://www.ncbi.nlm.nih.gov/pmc/articles/${front.pmcid}/`}>
                PubMed Central <ExternalLink size={11} aria-hidden />
              </NewTabLink>
            )}
          </div>
          {onSaveTags && (
            <div className="reader-tags" aria-label="Tags">
              {tags.map((tag) => (
                <span key={tag} className="tag-pill">
                  <span>{tag}</span>
                  <button
                    type="button"
                    className="tag-remove"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => onSaveTags(tags.filter((item) => item !== tag))}
                  >
                    <X size={11} aria-hidden />
                  </button>
                </span>
              ))}
              {addingTag ? (
                <form className="tag-add-form" onSubmit={submitTag}>
                  <input
                    ref={tagInputRef}
                    type="text"
                    className="tag-add-input"
                    value={tagDraft}
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setTagDraft('');
                        setAddingTag(false);
                      }
                    }}
                    onBlur={() => {
                      if (!tagDraft.trim()) setAddingTag(false);
                    }}
                    placeholder="Add tag"
                    aria-label="Add tag"
                  />
                  <button type="submit" className="btn btn-sm btn-primary" disabled={!tagDraft.trim()}>
                    Add
                  </button>
                </form>
              ) : (
                <button type="button" className="tag-add-btn" onClick={() => setAddingTag(true)}>
                  <Plus size={12} aria-hidden /> Tag
                </button>
              )}
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) { setFormat('auto'); onAttachPdf(file); }
              event.target.value = '';
            }}
          />
        </div>

        {citing && (
          <CitePanel
            fields={{
              title: front.title || set.title,
              authors: front.authors,
              journal: front.journal,
              year: front.year,
              doi: front.doi,
              pmid: front.pmid,
              pmcid: front.pmcid,
            }}
            onClose={() => setCiting(false)}
          />
        )}

        {abstractOnly && !refreshNote && (
          <div className="refresh-note">
            Only the abstract is free to read.{' '}
            <button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>Add the PDF</button>{' '}
            if you have it, and the summary will cover the whole paper.
          </div>
        )}
        {refreshNote && (
          <div className="refresh-note" role="status">
            {refreshNote}
            {' '}
            <button type="button" className="link-btn" onClick={() => setRefreshNote(null)}>
              Close
            </button>
          </div>
        )}

        {editing && (
          <div className="source-editor">
            {editorStale && (
              <p id="editor-stale" className="editor-stale" role="status">
                This paper changed while you were editing. Load the new version before you save.
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setDraft(set.markdown);
                    setEditorBase(set.markdown);
                  }}
                >
                  Load new version
                </button>
              </p>
            )}
            <textarea className="textarea" rows={10} value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
            <div className="paste-form-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!draft.trim() || editorStale}
                aria-describedby={editorStale ? 'editor-stale' : undefined}
                onClick={() => {
                  if (set.markdown !== editorBase) return;
                  onSaveMarkdown(draft);
                  setEditing(false);
                }}
              >
                Save
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="reader-switch reader-switch-side" role="group" aria-label="Show">
          <button type="button" className={pane === 'doc' ? 'reader-switch-on' : ''} aria-pressed={pane === 'doc'} onClick={() => setPane('doc')}>
            Paper
          </button>
          <button type="button" className={pane === 'tools' ? 'reader-switch-on' : ''} aria-pressed={pane === 'tools'} onClick={() => setPane('tools')}>
            Summary and tools
          </button>
        </div>

        <nav className="reader-tabs" aria-label="Paper tools">
          {TABS.map(({ mode: tab, label, icon: Icon }) => (
            <button
              key={tab}
              type="button"
              className={`reader-tab ${active === tab ? 'reader-tab-active' : ''}`}
              aria-pressed={active === tab}
              onClick={() => {
                onNavigate(tab);
                setPane('tools');
              }}
            >
              <Icon size={14} aria-hidden /> {label}
            </button>
          ))}
        </nav>

        <div className="reader-body">
          {active === 'explain' && <PaperGuide doc={material.doc} selected={selected} clearSelection={() => setSelected(null)} onLocate={jump} />}
          {active === 'notes' && (
            <NotesView
              material={material}
              markdown={set.markdown}
              title={set.title}
              onAddNote={onAddNote}
              onUpdateNote={onUpdateNote}
              onRemoveNote={onRemoveNote}
              onLocate={jump}
            />
          )}
          {active === 'data' && <DataView doc={material.doc} pmcid={front.pmcid} setId={set.id} onLocate={jump} />}
          {active === 'claims' && <ClaimsView doc={material.doc} pmcid={front.pmcid} setId={set.id} onLocate={jump} />}
          {active === 'find' && <FindView doc={material.doc} setId={set.id} onLocate={jump} />}
          {active === 'related' && <RelatedView pmid={front.pmid} doi={front.doi} />}
          {active === 'skim' && <SkimView doc={material.doc} pmcid={front.pmcid} setId={set.id} onLocate={jump} />}
        </div>
      </aside>
    </div>
  );
}
