import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Cable } from 'lucide-react';
import { connectReader, type ReaderConnection } from '../lib/reader-chat';
import { NewTabLink } from './Inline';

const ConnectionContext = createContext<{
  connection: ReaderConnection | null;
  setConnection: (connection: ReaderConnection | null) => void;
}>({ connection: null, setConnection: () => {} });

export function ReaderConnectionProvider({ children }: { children: ReactNode }) {
  const [connection, setConnection] = useState<ReaderConnection | null>(null);
  return <ConnectionContext.Provider value={{ connection, setConnection }}>{children}</ConnectionContext.Provider>;
}

export const useReaderConnection = () => useContext(ConnectionContext);

export function TamuConnection() {
  const { connection, setConnection } = useReaderConnection();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim() || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setStatus('');
    try {
      const next = await connectReader(code.trim(), request.signal);
      if (request.signal.aborted) return;
      setConnection(next);
      setCode('');
    } catch (error) {
      if (!request.signal.aborted) setStatus(error instanceof Error ? error.message : 'Connection failed.');
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  };

  return (
    <details className="guide-connection">
      <summary><Cable size={15} aria-hidden />{connection ? 'TAMU AI settings' : 'Connect TAMU AI'}</summary>
      {connection ? (
        <div className="guide-setup">
          <label>Model
            <select className="input" value={connection.model} onChange={(event) => setConnection({ ...connection, model: event.target.value })}>
              {connection.models.map((model) => <option key={model}>{model}</option>)}
            </select>
          </label>
          <button type="button" className="link-btn" onClick={() => { setConnection(null); setStatus(''); }}>Disconnect</button>
        </div>
      ) : (
        <form className="guide-setup" onSubmit={connect}>
          <p>Use your TAMU account for answers in this panel. The connector runs on your computer with Node.js 22 or newer.</p>
          <ol>
            <li><a href={`${import.meta.env.BASE_URL}tamu-reader.mjs`} download>Download the connector</a> and open a terminal in its folder.</li>
            <li>Run <code>node tamu-reader.mjs</code> and enter your <NewTabLink href="https://docs.tamus.ai/docs/prod/api-tool/create-and-test-api-key/">TAMU API key</NewTabLink> in the terminal.</li>
            <li>Keep the terminal open and enter its pairing code below.</li>
          </ol>
          <label>Pairing code
            <input type="password" className="input" value={code} autoComplete="off" spellCheck={false} onChange={(event) => setCode(event.target.value)} />
          </label>
          <button className="btn btn-sm" type="submit" disabled={busy || !code.trim()}>{busy ? 'Connecting…' : 'Connect'}</button>
          {status && <p role="alert">{status}</p>}
        </form>
      )}
    </details>
  );
}
