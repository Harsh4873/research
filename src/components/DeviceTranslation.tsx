import { useEffect, useId, useRef, useState } from 'react';

interface BrowserTranslator {
  translate(text: string, options: { signal: AbortSignal }): Promise<string>;
  destroy(): void;
}

interface LanguagePair {
  sourceLanguage: string;
  targetLanguage: string;
}

interface TranslatorAPI {
  availability(pair: LanguagePair): Promise<string>;
  create(options: LanguagePair & {
    signal: AbortSignal;
    monitor(target: EventTarget): void;
  }): Promise<BrowserTranslator>;
}

const SOURCE_LANGUAGES = [
  ['ar', 'Arabic'], ['bn', 'Bengali'], ['zh', 'Chinese (Simplified)'], ['zh-Hant', 'Chinese (Traditional)'],
  ['nl', 'Dutch'], ['fr', 'French'], ['de', 'German'], ['el', 'Greek'], ['hi', 'Hindi'], ['id', 'Indonesian'],
  ['it', 'Italian'], ['ja', 'Japanese'], ['ko', 'Korean'], ['pl', 'Polish'], ['pt', 'Portuguese'],
  ['ru', 'Russian'], ['es', 'Spanish'], ['sv', 'Swedish'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['vi', 'Vietnamese'],
];

export function DeviceTranslation({ text }: { text: string }) {
  const api = (globalThis as { Translator?: TranslatorAPI }).Translator;
  const [source, setSource] = useState('');
  const id = useId();
  if (!api?.create || !api.availability || !text.trim()) return null;

  return (
    <section className="guide-task" aria-label="Translation">
      <div>
        <label htmlFor={id}>Original language</label>
        <select id={id} className="input" value={source} onChange={event => setSource(event.target.value)}>
          <option value="">Choose a language</option>
          {SOURCE_LANGUAGES.map(([code, name]) => <option value={code} key={code}>{name}</option>)}
        </select>
      </div>
      {source && <TranslatePassage key={JSON.stringify([source, text])} api={api} source={source} text={text} />}
    </section>
  );
}

function TranslatePassage({ api, source, text }: { api: TranslatorAPI; source: string; text: string }) {
  const [available, setAvailable] = useState('');
  const [status, setStatus] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    let current = true;
    void api.availability({ sourceLanguage: source, targetLanguage: 'en' })
      .then(value => { if (current) setAvailable(value); })
      .catch(() => { /* create() can still report the device's availability. */ });
    return () => {
      current = false;
      active.current?.abort();
    };
  }, [api, source]);

  async function translate() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setStatus('Getting ready…');
    setResult('');
    setError('');
    let translator: BrowserTranslator | undefined;
    try {
      // Start inside the button gesture so the browser can download the language pack.
      translator = await api.create({
        sourceLanguage: source, targetLanguage: 'en', signal,
        monitor(target) {
          target.addEventListener('downloadprogress', event => {
            const { loaded } = event as ProgressEvent;
            if (!signal.aborted) setStatus(`Downloading the language, ${Math.round(loaded * 100)}%`);
          }, { signal });
        },
      });
      if (signal.aborted) return;
      setStatus('Translating…');
      const translated = await translator.translate(text, { signal });
      if (!signal.aborted) setResult(translated);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof DOMException && reason.name === 'QuotaExceededError') {
        setError('This passage is too long for your browser. Highlight a shorter one.');
      } else {
        setError('Your browser couldn’t translate this. Check the language and your connection.');
      }
    } finally {
      translator?.destroy();
      if (!signal.aborted) setStatus('');
    }
  }

  if (available === 'unavailable') {
    return <p role="status" className="guide-hint">Your browser can’t translate this language.</p>;
  }
  return (
    <>
      {available === 'downloadable' && !status && !result &&
        <p className="guide-hint">Your browser may need to download this language first.</p>}
      <div className="guide-run">
        <button type="button" className="btn btn-sm" disabled={!!status} onClick={() => void translate()}>
          Translate to English
        </button>
      </div>
      <p role="status" className="guide-hint" hidden={!status}>{status}</p>
      {error && <p role="alert" className="guide-error">{error}</p>}
      {result && <div className="guide-reading" aria-live="polite"><h3>In English</h3><p lang="en">{result}</p></div>}
    </>
  );
}
