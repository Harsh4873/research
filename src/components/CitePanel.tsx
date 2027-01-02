import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { toApa, toBibtex, toRis, bibKey, type CiteFields } from '../lib/cite';
import { copyText } from '../lib/clipboard';
import { downloadText } from './PaperViews';

type Format = 'apa' | 'bibtex' | 'ris';

const FORMATS: Array<{ id: Format; label: string }> = [
  { id: 'apa', label: 'APA' },
  { id: 'bibtex', label: 'BibTeX' },
  { id: 'ris', label: 'RIS' },
];

/** Copy or save a reference for this paper in the format a reference manager takes. */
export function CitePanel({ fields, onClose }: { fields: CiteFields; onClose: () => void }) {
  const [format, setFormat] = useState<Format>('apa');
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const timerRef = useRef<number | null>(null);
  const text = format === 'apa' ? toApa(fields) : format === 'bibtex' ? toBibtex(fields) : toRis(fields);
  const file = format === 'bibtex' ? `${bibKey(fields)}.bib` : format === 'ris' ? `${bibKey(fields)}.ris` : null;

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  return (
    <div className="cite-panel" role="region" aria-label="Cite this paper">
      <div className="cite-panel-head">
        <div className="cite-tabs" role="group" aria-label="Citation format">
          {FORMATS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={format === item.id ? 'reader-switch-on' : ''}
              aria-pressed={format === item.id}
              onClick={() => {
                clearTimer();
                setFormat(item.id);
                setCopied(null);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" title="Close" aria-label="Close citation" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </div>
      <pre className={`cite-text cite-${format}`}>{text}</pre>
      <div className="cite-actions">
        <button
          type="button"
          className={`btn btn-sm ${copied === 'yes' ? 'btn-success' : 'btn-ghost'}`}
          onClick={async () => {
            clearTimer();
            setCopied((await copyText(text)) ? 'yes' : 'no');
            timerRef.current = window.setTimeout(() => {
              timerRef.current = null;
              setCopied(null);
            }, 2200);
          }}
        >
          {copied === 'yes' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{' '}
          {copied === 'yes' ? 'Copied' : copied === 'no' ? 'Could not copy' : 'Copy'}
        </button>
        {file && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => downloadText(text, file, format === 'bibtex' ? 'application/x-bibtex' : 'application/x-research-info-systems')}
          >
            <Download size={14} aria-hidden /> Save {file.slice(file.lastIndexOf('.'))}
          </button>
        )}
      </div>
    </div>
  );
}
