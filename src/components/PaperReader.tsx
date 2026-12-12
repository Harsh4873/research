import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Download,
  Highlighter,
  FileText,
  NotebookPen,
  ExternalLink,
  FileUp,
  Pencil,
  BookMarked,
  Quote,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  Zap,
  Network,
} from 'lucide-react';
import type { Mode, StudyMaterial, StudySet } from '../model';
import { paperSubtitle } from '../lib/paper-set';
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

const TABS: { mode: Mode; label: string; icon: typeof BookOpen }[] = [
  { mode: 'explain', label: 'Explain', icon: NotebookPen },
  { mode: 'skim', label: 'Skim', icon: Zap },
  { mode: 'notes', label: 'Notes', icon: BookOpen },
  { mode: 'data', label: 'Data', icon: Table2 },
  { mode: 'claims', label: 'Claims', icon: Quote },
  { mode: 'find', label: 'Find', icon: Search },
  { mode: 'related', label: 'Related', icon: Network },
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
  onDelete,
  onExport,
  onRefresh,
  pdfBytes,
  pdfStatus,
  onAttachPdf,
  onRetryPdf,
}: {
  set: StudySet;
  material: StudyMaterial;
  mode: Mode;
  onNavigate: (mode: Mode) => void;
  onBack: () => void;
  backLabel: string;
  onSaveMarkdown: (markdown: string) => void;
  onAddNote: (note: string) => void;
  onDelete: () => void;
  onExport: () => void;
  onRefresh?: (set: StudySet) => Promise<string>;
  pdfBytes: ArrayBuffer | null;
  pdfStatus: PdfLoadStatus;
  onAttachPdf: (file: File) => void;
  onRetryPdf?: () => void;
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
      setHighlight(text ? { id: 'selection', section: page ? `Selection · page ${page}` : 'Selected text', text } : null);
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
  const active = TABS.some((tab) => tab.mode === mode) ? mode : 'explain';
  const abstractOnly = /PubMed abstract/i.test(front.source ?? '');
  const refreshTitle = abstractOnly
    ? 'Re-fetch this paper. The full text may be available now'
    : 'Re-fetch this paper from its source';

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
              <Highlighter size={14} aria-hidden /> {highlight.text.length > 12000 ? 'Select up to 12,000 characters' : 'Use selection'}
            </button>
          )}
        </div>
        <div className="reader-switch" role="group" aria-label="Show">
          <button type="button" className={pane === 'doc' ? 'reader-switch-on' : ''} aria-pressed={pane === 'doc'} onClick={() => setPane('doc')}>
            Paper
          </button>
          <button type="button" className={pane === 'tools' ? 'reader-switch-on' : ''} aria-pressed={pane === 'tools'} onClick={() => setPane('tools')}>
            Tools
          </button>
        </div>
        {showPdf ? (
          <PdfPane bytes={pdfBytes} locate={locate} />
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
                  ? 'No PDF on this device.'
                  : 'Opening the PDF…'}
            </p>
            <p>
              <button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>Add a PDF</button>{' · '}
              <button type="button" className="link-btn" onClick={() => chooseFormat('text')}>
                Read the text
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
                className={`icon-btn ${citing ? 'icon-btn-on' : ''}`}
                title="Cite this paper"
                aria-label="Cite this paper"
                aria-expanded={citing}
                onClick={() => setCiting((value) => !value)}
              >
                <BookMarked size={16} aria-hidden />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Add or replace the PDF"
                aria-label="Add or replace the PDF"
                onClick={() => fileRef.current?.click()}
              >
                <FileUp size={16} aria-hidden />
              </button>
              <button
                type="button"
                className="icon-btn"
                title="Edit source markdown"
                aria-label="Edit source markdown"
                onClick={() => {
                  if (!editing) {
                    setDraft(set.markdown);
                    setEditorBase(set.markdown);
                  }
                  setEditing((value) => !value);
                }}
              >
                <Pencil size={16} aria-hidden />
              </button>
              {onRefresh && (front.pmcid || front.pmid || front.doi) ? (
                <button
                  type="button"
                  className="icon-btn"
                  title={refreshTitle}
                  aria-label={refreshTitle}
                  disabled={refreshing}
                  onClick={async () => {
                    setRefreshing(true);
                    try {
                      setRefreshNote(await onRefresh(set));
                    } finally {
                      setRefreshing(false);
                    }
                  }}
                >
                  <RefreshCw size={16} aria-hidden className={refreshing ? 'spin' : undefined} />
                </button>
              ) : null}
              <button type="button" className="icon-btn" title="Download Markdown" aria-label="Download Markdown" onClick={() => {
                const url = URL.createObjectURL(new Blob([set.markdown], { type: 'text/markdown' }));
                const link = document.createElement('a');
                link.href = url;
                link.download = (set.title.replace(/[^\w-]+/g, '-').slice(0, 80) || 'paper') + '.md';
                link.click();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}>
                <FileText size={16} aria-hidden />
              </button>
              <button type="button" className="icon-btn" title="Export as JSON" aria-label="Export as JSON" onClick={onExport}>
                <Download size={16} aria-hidden />
              </button>
              <button type="button" className="icon-btn icon-btn-danger" title="Remove paper" aria-label="Remove paper" onClick={onDelete}>
                <Trash2 size={16} aria-hidden />
              </button>
            </div>
          </div>
          <h1 className="reader-title">{set.title}</h1>
          <div className="reader-meta">
            {abstractOnly && <span>{material.doc.blocks.some((block) => block.type === 'heading' && /^abstract$/i.test(block.text)) ? 'Abstract only' : 'Citation only'}</span>}
            {front.textlayer === 'empty' && <span>Scanned PDF</span>}
            {subtitle && <span>{subtitle}</span>}
            {publisherPdf && <NewTabLink href={publisherPdf}>Source PDF <ExternalLink size={11} aria-hidden /></NewTabLink>}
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
                {front.pmcid} <ExternalLink size={11} aria-hidden />
              </NewTabLink>
            )}
          </div>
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

        {refreshNote && (
          <div className="refresh-note" role="status">
            {refreshNote}
            <button type="button" className="link-btn" onClick={() => setRefreshNote(null)}>
              Dismiss
            </button>
          </div>
        )}

        {editing && (
          <div className="source-editor">
            {editorStale && (
              <p id="editor-stale" className="editor-stale" role="status">
                The saved paper changed while this editor was open. Reload the editor before saving.
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setDraft(set.markdown);
                    setEditorBase(set.markdown);
                  }}
                >
                  Reload editor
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
            Tools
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
          {active === 'notes' && <NotesView material={material} markdown={set.markdown} onAddNote={onAddNote} />}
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
