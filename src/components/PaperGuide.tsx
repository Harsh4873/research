import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import type { ParsedDoc } from '../model';
import { copyText } from '../lib/clipboard';
import { findEvidence, guidePassages, plainEnglish, type GuidePassage } from '../lib/paper-guide';
import { chatPassages, handoffPrompt, questionContext, requestAnswer, type GuideMode } from '../lib/reader-chat';
import { TamuConnection, useReaderConnection } from './TamuConnection';
import { DeviceTranslation } from './DeviceTranslation';
import { AnswerText } from './AnswerText';

interface GuideProps {
  doc: ParsedDoc;
  selected: GuidePassage | null;
  clearSelection: () => void;
  onLocate: (text: string, reveal: boolean) => void;
}

export function PaperGuide({ doc, selected, clearSelection, onLocate }: GuideProps) {
  const passages = useMemo(() => guidePassages(doc), [doc]);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<GuideMode>('explain');
  const [live, setLive] = useState(false);
  const [question, setQuestion] = useState('');
  const { connection } = useReaderConnection();
  useEffect(() => {
    if (!connection) setLive(false);
  }, [connection]);
  const position = Math.min(index, Math.max(0, passages.length - 1));
  const current = selected ?? passages[position];
  const changePassage = (next: number) => {
    const passage = passages[next];
    if (!passage) return;
    clearSelection();
    setIndex(next);
    onLocate(passage.text, false);
  };

  return (
    <section className="paper-guide" aria-label="Explain a passage">
      {current ? (
        <>
          <div className="guide-source">
            <label htmlFor="guide-passage">Highlight text in the paper, or pick a passage</label>
            <div className="guide-picker">
              <select id="guide-passage" className="input" value={selected ? 'selection' : position} onChange={(e) => changePassage(Number(e.target.value))}>
                {selected && <option value="selection">{selected.section}</option>}
                {passages.map((p, i) => <option key={p.id} value={i}>{p.section}: {p.text.slice(0, 55)}</option>)}
              </select>
              <button type="button" className="icon-btn" aria-label="Previous passage" title="Previous passage" disabled={position === 0} onClick={() => changePassage(position - 1)}><ChevronLeft size={15} /></button>
              <button type="button" className="icon-btn" aria-label="Next passage" title="Next passage" disabled={position >= passages.length - 1} onClick={() => changePassage(position + 1)}><ChevronRight size={15} /></button>
            </div>
            <blockquote className="guide-original">{current.text}</blockquote>
            <button type="button" className="link-btn" onClick={() => onLocate(current.text, true)}>Show in paper</button>
          </div>
          <div className="guide-modes" role="group" aria-label="What to do with it">
            {(['explain', 'translate', 'ask'] as const).map((value) => (
              <button type="button" key={value} aria-pressed={mode === value} onClick={() => { setMode(value); setLive(false); }}>
                {{ explain: 'Explain', translate: 'Translate', ask: 'Ask a question' }[value]}
              </button>
            ))}
          </div>
          {mode === 'translate' && !connection && <DeviceTranslation text={current.text} />}
          <GuideTask key={JSON.stringify([mode, current.id, current.text, connection?.model])}
            mode={mode} current={current} passages={passages} question={question} setQuestion={setQuestion} onLocate={(text) => onLocate(text, true)}
            live={live && !!connection} onLive={setLive} />
          <TamuConnection />
        </>
      ) : (
        <p className="guide-hint">There’s no text to work with here, which happens with scanned PDFs. Try opening the paper by its DOI instead.</p>
      )}
    </section>
  );
}

interface TaskProps {
  mode: GuideMode;
  current: GuidePassage;
  passages: GuidePassage[];
  onLocate: (text: string) => void;
  question: string;
  setQuestion: (text: string) => void;
  live: boolean;
  onLive: (enabled: boolean) => void;
}

function GuideTask({ mode, current, passages, onLocate, live, onLive, question, setQuestion }: TaskProps) {
  const { connection } = useReaderConnection();
  const [submitted, setSubmitted] = useState(false);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [manualPrompt, setManualPrompt] = useState('');
  const [requestId, setRequestId] = useState(0);
  const [busy, setBusy] = useState(false);
  const evidence = useMemo(() => mode === 'ask' && question.trim() ? findEvidence(passages, question) : [], [mode, passages, question]);
  const context = useMemo(() => mode === 'ask' ? questionContext(passages, evidence, current) : [current], [mode, passages, evidence, current]);
  const excerpts = useMemo(() => chatPassages(context), [context]);
  const valid = mode !== 'ask' || !!question.trim();
  const runAutomatically = live && mode !== 'ask';
  const localReading = mode === 'explain' ? plainEnglish(current.text) : '';
  const manual = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!connection || (!requestId && !runAutomatically)) return;
    const request = new AbortController();
    setBusy(true);
    setError('');
    setAnswer('');
    void requestAnswer(connection, mode, excerpts, question, request.signal)
      .then((text) => { if (!request.signal.aborted) setAnswer(text); })
      .catch((err) => { if (!request.signal.aborted) setError(err instanceof Error ? err.message : 'TAMU AI didn’t answer. Try again.'); })
      .finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [connection, mode, excerpts, question, runAutomatically, requestId]);

  const copyPrompt = async () => {
    const prompt = handoffPrompt(mode, question, excerpts);
    if (await copyText(prompt)) setCopyStatus('Copied. Now paste it into your AI chat.');
    else {
      setManualPrompt(prompt);
      setCopyStatus('Copy the text below, then paste it into your AI chat.');
      requestAnimationFrame(() => manual.current?.select());
    }
  };

  return (
    <div className="guide-task">
      {mode === 'ask' && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (!valid || busy) return;
          setSubmitted(true);
          if (connection) setRequestId((id) => id + 1);
        }}>
          <label htmlFor="guide-question">Question about this paper</label>
          <textarea id="guide-question" className="textarea" rows={2} maxLength={2000} value={question}
            placeholder="What did the authors find?" onChange={(event) => {
              setRequestId(0); setQuestion(event.target.value); setSubmitted(false);
              setAnswer(''); setError(''); setCopyStatus(''); setManualPrompt(''); setBusy(false);
            }} />
          <button className="btn btn-primary btn-sm" type="submit" disabled={!valid || busy}>
            {connection ? 'Ask TAMU AI' : 'Find it in the paper'}
          </button>
        </form>
      )}
      {mode === 'explain' && !answer && localReading !== current.text && (
        <div className="guide-reading">
          <h3>With simpler words</h3>
          <p>{localReading}</p>
        </div>
      )}
      {mode === 'ask' && submitted && !connection && (
        <section className="guide-evidence">
          <h3>What the paper says about it</h3>
          {evidence.length ? evidence.map((passage) => (
            <div key={passage.id}><p>{passage.text}</p>
              <button type="button" className="link-btn" onClick={() => onLocate(passage.text)}>{passage.section} <ArrowUpRight size={13} aria-hidden /></button>
            </div>
          )) : <p>Nothing matched. Try a word the authors would use.</p>}
        </section>
      )}
      {connection && mode !== 'ask' && (
        <div className="guide-run">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setRequestId((id) => id + 1)}>
            {mode === 'translate' ? 'Translate to English' : 'Explain with TAMU AI'}
          </button>
          <label className="guide-live"><input type="checkbox" checked={live} onChange={(e) => { setRequestId(0); setBusy(false); onLive(e.target.checked); }} /> Do this for each passage I pick</label>
        </div>
      )}
      {connection && mode === 'ask' && <p className="guide-hint">Sends {context.length} {context.length === 1 ? 'passage' : 'passages'} from the paper with your question.</p>}
      {busy && <p className="guide-hint" role="status">Waiting for TAMU AI…</p>}
      {error && <p className="guide-error" role="alert">{error}</p>}
      {answer && (
        <section className="guide-reading guide-answer" aria-live="polite">
          <h3>{mode === 'translate' ? 'In English' : mode === 'ask' ? 'Answer' : 'Explanation'}</h3>
          <AnswerText text={answer} citations={mode === 'ask' ? context.length : 0}
            onCite={mode === 'ask' ? (i) => { const passage = context[i]; if (passage) onLocate(passage.text); } : undefined} />
          {mode === 'ask' && <details className="guide-citations"><summary>Passages it used ({context.length})</summary>
            {context.map((passage, i) => <button type="button" className="cite-jump" key={passage.id} onClick={() => onLocate(passage.text)}>[{i + 1}] {passage.section}: {passage.text.slice(0, 95)}</button>)}
          </details>}
        </section>
      )}
      {(!connection || error) && (
        <div className="guide-handoff">
          <button type="button" className="btn btn-sm" disabled={!valid} onClick={() => void copyPrompt()}><Copy size={14} aria-hidden /> Copy for an AI chat</button>
          <p className="guide-hint" role={copyStatus ? 'status' : undefined}>
            {copyStatus || (mode === 'ask'
              ? 'Copies your question with the passages it needs. Paste it into the AI chat you use.'
              : `Copies this passage with instructions to ${mode === 'translate' ? 'translate' : 'explain'} it. Paste it into the AI chat you use.`)}
          </p>
          {manualPrompt && <textarea ref={manual} aria-label="Text to copy" className="textarea" rows={4} value={manualPrompt} readOnly />}
        </div>
      )}
    </div>
  );
}
