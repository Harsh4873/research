import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileDown,
  Mic,
  MicOff,
  Pause,
  Play,
  Plus,
  Square,
  Volume2,
} from 'lucide-react';
import type { Block, ListBlock, StudyMaterial } from '../model';
import { normalizeKey } from '../lib/extract';
import { useSpeechInput } from '../lib/speech';
import { speakableSegments, useReadAloud } from '../lib/readaloud';
import { copyText } from '../lib/clipboard';
import { extractNoteQuote, listPaperNotes, plainTitle, splitPaperNotes } from '../lib/paper-set';
import { safeFileName } from '../lib/table-tools';
import { scrollInPane } from '../lib/scroll';
import { InlineRuns } from './Inline';
import { DocTable } from './DocTable';
import { downloadText } from './PaperViews';

const ABSTRACT_LABEL = /^(?:background|introduction|objectives?|aims?|purpose|(?:materials and )?methods?|design|setting|participants|interventions?|measurements?|results?|findings?|discussion|conclusions?|interpretation|significance|importance|funding)(?: and \w+)*$/i;
const READING_RATES = [0.75, 1, 1.25, 1.5];

interface NotesViewProps {
  material: StudyMaterial;
  markdown: string;
  title?: string;
  onAddNote: (note: string) => void;
  onUpdateNote?: (index: number, note: string) => void;
  onRemoveNote: (index: number) => void;
  onLocate?: (quote: string) => void;
}

export function NotesView({ material, markdown, title, onAddNote, onUpdateNote, onRemoveNote, onLocate }: NotesViewProps) {
  const termKeys = useMemo(() => new Set(material.terms.map((t) => normalizeKey(t.term))), [material]);
  const notes = useMemo(() => listPaperNotes(markdown), [markdown]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [copiedAll, setCopiedAll] = useState<'copied' | 'failed' | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  // "Methods: …" in a structured abstract looks like a definition but isn't one.
  const terms = material.terms.filter((term) => term.source !== 'table' && term.source !== 'section' && !ABSTRACT_LABEL.test(term.term.trim()));

  const segments = useMemo(() => speakableSegments(material.doc.blocks), [material]);
  const reader = useReadAloud(segments);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  // Follow along inside the notes column. The window itself does not scroll.
  useEffect(() => {
    if (reader.status !== 'playing' || reader.activeBlock < 0) return;
    const el = document.getElementById(`b-${reader.activeBlock}`);
    if (!el) return;
    const root = el.closest('.reader-body');
    if (root instanceof HTMLElement) {
      const rect = el.getBoundingClientRect();
      const box = root.getBoundingClientRect();
      if (rect.top < box.top + 24 || rect.bottom > box.bottom - 24) scrollInPane(el, 'center');
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < 80 || rect.bottom > window.innerHeight - 40) scrollInPane(el, 'center');
  }, [reader.activeBlock, reader.status]);

  const notesDocument = useMemo(() => {
    const cleanTitle = plainTitle(title || material.doc.title || 'Paper');
    return `# Notes: ${cleanTitle}\n\n${notes.join('\n\n')}\n`;
  }, [title, material.doc.title, notes]);

  const saveEdit = () => {
    if (editingIndex === null || !editingDraft.trim()) return;
    onUpdateNote?.(editingIndex, editingDraft.trim());
    setEditingIndex(null);
    setEditingDraft('');
  };

  return (
    <div className="notes-main">
      <NoteComposer onAdd={onAddNote} />
      {notes.length > 0 && (
        <>
          <div className="notes-export-bar">
            <span className="notes-count">{notes.length} {notes.length === 1 ? 'note' : 'notes'}</span>
            <div className="notes-export-actions">
              <button
                type="button"
                className={`btn btn-sm ${copiedAll === 'copied' ? 'btn-success' : 'btn-ghost'}`}
                onClick={async () => {
                  if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                  const ok = await copyText(notes.join('\n\n'));
                  setCopiedAll(ok ? 'copied' : 'failed');
                  copyTimerRef.current = window.setTimeout(() => {
                    copyTimerRef.current = null;
                    setCopiedAll(null);
                  }, 2200);
                }}
              >
                {copiedAll === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{' '}
                {copiedAll === 'copied' ? 'Copied' : copiedAll === 'failed' ? 'Could not copy' : 'Copy notes'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => downloadText(notesDocument, `${safeFileName(plainTitle(title || material.doc.title || 'paper'), 'paper')} notes.md`, 'text/markdown')}
              >
                <FileDown size={14} aria-hidden /> Save notes
              </button>
            </div>
          </div>
          <ul className="note-list" aria-label="Your notes">
            {notes.map((note, index) => {
              const isEditing = editingIndex === index;
              const quote = extractNoteQuote(note);
              return (
                <li key={`${index}-${note.slice(0, 24)}`} className={isEditing ? 'note-item-editing' : undefined}>
                  {isEditing ? (
                    <div className="note-edit-form">
                      <textarea
                        className="textarea"
                        rows={3}
                        aria-label="Edit note"
                        value={editingDraft}
                        onChange={(event) => setEditingDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                            event.preventDefault();
                            saveEdit();
                          } else if (event.key === 'Escape') {
                            setEditingIndex(null);
                            setEditingDraft('');
                          }
                        }}
                      />
                      <div className="paste-form-actions">
                        <button type="button" className="btn btn-primary btn-sm" disabled={!editingDraft.trim()} onClick={saveEdit}>
                          Save
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditingIndex(null); setEditingDraft(''); }}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="note-body">
                        <p>{note}</p>
                        {quote && onLocate && (
                          <button type="button" className="cite-jump note-jump" onClick={() => onLocate(quote)}>
                            Show in paper
                          </button>
                        )}
                      </div>
                      <div className="note-item-actions">
                        {onUpdateNote && (
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => {
                              setEditingIndex(index);
                              setEditingDraft(note);
                            }}
                          >
                            Edit
                          </button>
                        )}
                        <button type="button" className="link-btn" onClick={() => onRemoveNote(index)}>Remove</button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {terms.length > 0 && (
        <section className="glossary" aria-label="Abbreviations and terms">
          <h2 className="pane-title">Abbreviations and terms</h2>
          <dl className="glossary-grid">
            {terms.map((term) => (
              <div key={term.id} className="glossary-item">
                <dt className="glossary-term">{term.term}</dt>
                <dd className="glossary-def">{term.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section aria-label="Listen">
        <h2 className="pane-title">Listen</h2>
        <ReadingToolbar reader={reader} text={splitPaperNotes(markdown).content} hasSegments={segments.length > 0} />
        <details className="notes-text" open={reader.status !== 'idle' || undefined}>
          <summary>Show the text here</summary>
          <article className={`article ${reader.status !== 'idle' ? 'is-reading' : ''}`}>
            {material.doc.blocks.map((block, i) => (
              <BlockView key={i} block={block} index={i} activeBlock={reader.activeBlock} termKeys={termKeys} />
            ))}
          </article>
        </details>
      </section>
    </div>
  );
}

function ReadingToolbar({
  reader,
  text,
  hasSegments,
}: {
  reader: ReturnType<typeof useReadAloud>;
  text: string;
  hasSegments: boolean;
}) {
  const [copyNote, setCopyNote] = useState<'copied' | 'failed' | null>(null);
  const active = reader.status !== 'idle';

  const copy = async () => {
    const ok = await copyText(text.replace(/^---\n[\s\S]*?\n---\n+/, ''));
    setCopyNote(ok ? 'copied' : 'failed');
    window.setTimeout(() => setCopyNote(null), 2200);
  };

  return (
    <div className={`reading-bar ${active ? 'reading-bar-active' : ''}`}>
      <div className="reading-controls">
        {reader.supported && hasSegments ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={reader.toggle}>
            {reader.status === 'playing' ? (
              <>
                <Pause size={15} aria-hidden /> Pause
              </>
            ) : (
              <>
                {reader.status === 'paused' ? <Play size={15} aria-hidden /> : <Volume2 size={15} aria-hidden />}
                {reader.status === 'paused' ? 'Resume' : 'Listen'}
              </>
            )}
          </button>
        ) : (
          <span className="reading-hint">
            This browser can’t read aloud.
          </span>
        )}

        {active && (
          <>
            <button type="button" className="icon-btn icon-btn-sm" onClick={reader.stop} aria-label="Stop reading" title="Stop">
              <Square size={14} aria-hidden />
            </button>
            <div className="rate-group" role="group" aria-label="Reading speed">
              {READING_RATES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`rate-chip ${reader.rate === r ? 'rate-chip-active' : ''}`}
                  aria-pressed={reader.rate === r}
                  onClick={() => reader.setRate(r)}
                >
                  {r}×
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <button type="button" className={`btn btn-sm ${copyNote === 'copied' ? 'btn-success' : ''}`} onClick={copy}>
        {copyNote === 'copied' ? (
          <>
            <Check size={15} aria-hidden /> Copied
          </>
        ) : copyNote === 'failed' ? (
          <>
            <Copy size={15} aria-hidden /> Could not copy
          </>
        ) : (
          <>
            <Copy size={15} aria-hidden /> Copy the text
          </>
        )}
      </button>

      {active && (
        <div className="reading-progress" aria-hidden>
          <div className="reading-progress-fill" style={{ width: `${Math.round(reader.progress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

function NoteComposer({ onAdd }: { onAdd: (note: string) => void }) {
  const [body, setBody] = useState('');
  const speech = useSpeechInput(body, setBody);

  const submit = () => {
    if (!body.trim()) return;
    speech.stop();
    onAdd(body.trim());
    setBody('');
  };

  return (
    <section className={`note-composer ${speech.listening ? 'is-listening' : ''}`} aria-label="Add a note">
      <div className="note-composer-heading">
        <div>
          <h2 className="pane-title">Your notes</h2>
        </div>
        {speech.supported && (
          <button
            type="button"
            className={`btn btn-sm ${speech.listening ? 'btn-danger' : 'btn-ghost'}`}
            onClick={speech.listening ? speech.stop : speech.start}
            aria-pressed={speech.listening}
          >
            {speech.listening ? <MicOff size={15} aria-hidden /> : <Mic size={15} aria-hidden />}
            {speech.listening ? 'Stop dictation' : 'Dictate'}
          </button>
        )}
      </div>
      <textarea
        className="textarea"
        rows={4}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            submit();
          }
        }}
        readOnly={speech.listening}
        placeholder="Write a note about this paper"
        aria-label="New note"
      />
      <div className="note-composer-footer">
        <span className="speech-status" aria-live="polite">
          {speech.listening ? <><i /> Listening…</> : speech.error ?? ''}
        </span>
        <button type="button" className="btn btn-primary btn-sm" disabled={!body.trim()} onClick={submit}>
          <Plus size={15} aria-hidden /> Add note
        </button>
      </div>
    </section>
  );
}

function BlockView({
  block,
  index,
  activeBlock,
  termKeys,
}: {
  block: Block;
  index: number;
  activeBlock: number;
  termKeys: Set<string>;
}) {
  const speaking = index >= 0 && index === activeBlock;
  const anchorId = index >= 0 ? `b-${index}` : undefined;
  const speakingClass = speaking ? 'speaking' : undefined;
  switch (block.type) {
    case 'heading': {
      const depth = Math.min(6, block.depth + 1);
      const Tag = `h${depth}` as 'h2';
      return (
        <Tag id={`h-${block.id}`}>
          <span id={anchorId} className={speakingClass}>
            <InlineRuns runs={block.inlines} termKeys={termKeys} />
          </span>
        </Tag>
      );
    }
    case 'para':
      return (
        <p id={anchorId} className={speakingClass}>
          <InlineRuns runs={block.inlines} termKeys={termKeys} />
        </p>
      );
    case 'list':
      return (
        <div id={anchorId} className={speakingClass}>
          <ListView list={block} termKeys={termKeys} />
        </div>
      );
    case 'table':
      return <DocTable id={anchorId} className={speaking ? 'speaking' : ''} block={block} />;
    case 'quote':
      return (
        <blockquote id={anchorId} className={speakingClass}>
          {block.blocks.map((child, i) => (
            <BlockView key={i} block={child} index={-2} activeBlock={activeBlock} termKeys={termKeys} />
          ))}
        </blockquote>
      );
    case 'code':
      return (
        <pre>
          <code>{block.code}</code>
        </pre>
      );
    case 'rule':
      return <hr />;
    default:
      return null;
  }
}

function ListView({ list, termKeys }: { list: ListBlock; termKeys: Set<string> }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag>
      {list.items.map((item, i) => (
        <li key={i}>
          <InlineRuns runs={item.inlines} termKeys={termKeys} />
          {item.children && <ListView list={item.children} termKeys={termKeys} />}
        </li>
      ))}
    </Tag>
  );
}
