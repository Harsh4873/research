import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ReaderCredentialStore } from '../lib/reader-credential-store';
import { connectReader, type ReaderConnection } from '../lib/reader-chat';
import { NewTabLink } from './Inline';

interface Session {
  account: ReaderCredentialStore | null;
  connection: ReaderConnection | null;
  saved: boolean;
  busy: boolean;
  error: string;
  canRetry: boolean;
}

const MODEL_KEY = 'research-tamu-model';

/** Reuse the model picked last time on this device, when the account still offers it. */
function withSavedModel(connection: ReaderConnection): ReaderConnection {
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved && connection.models.includes(saved)) return { ...connection, model: saved };
  } catch {
    // Storage can be unavailable in private windows; the default model still works.
  }
  return connection;
}

function emptySession(account: ReaderCredentialStore | null): Session {
  return { account, connection: null, saved: false, busy: !!account, error: '', canRetry: false };
}

const ConnectionContext = createContext({
  ...emptySession(null),
  connect: async (_key: string) => {},
  disconnect: async () => {},
  retry: async () => {},
  selectModel: (_model: string) => {},
});

export const useReaderConnection = () => useContext(ConnectionContext);

export function ReaderConnectionProvider({ children, account = null }: { children: ReactNode; account?: ReaderCredentialStore | null }) {
  const [session, setSession] = useState(() => emptySession(account));
  const active = useRef<AbortController | null>(null);
  const current = useRef(session);
  current.current = session;
  const tabConnection = useRef<ReaderConnection | null>(null);

  function begin() {
    active.current?.abort();
    const task = new AbortController();
    active.current = task;
    return task;
  }

  function update(task: AbortController, changes: Partial<Session>) {
    if (task.signal.aborted) return;
    setSession(previous => previous.account === account ? { ...previous, ...changes } : previous);
  }

  async function restore(task: AbortController, guest: ReaderConnection | null = null) {
    if (!account) return;
    try {
      const key = await account.read();
      if (task.signal.aborted) return;
      if (key) {
        const existing = current.current.account === account ? current.current.connection : null;
        update(task, { saved: true, connection: existing?.apiKey === key ? existing : null });
        const connection = existing?.apiKey === key ? existing : withSavedModel(await connectReader(key, task.signal));
        update(task, { connection, error: '' });
      } else if (guest) {
        update(task, { connection: guest });
        await account.save(guest.apiKey);
        update(task, { saved: true, error: '' });
      } else {
        update(task, { connection: null, saved: false, error: '' });
      }
    } catch (error) {
      update(task, { canRetry: true, error: error instanceof Error ? error.message : 'Could not restore the saved key.' });
    } finally {
      update(task, { busy: false });
    }
  }

  useEffect(() => {
    setSession(emptySession(account));
    const guest = tabConnection.current;
    tabConnection.current = null;
    if (account) void restore(begin(), guest);
    return () => active.current?.abort();
  }, [account]);

  useEffect(() => {
    if (!account) return;
    const refresh = () => {
      const last = current.current;
      if (document.visibilityState !== 'visible' || last.account !== account || last.busy || (last.connection && !last.saved)) return;
      void restore(begin());
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [account]);

  async function connect(key: string) {
    const task = begin();
    update(task, { busy: true, error: '', canRetry: false });
    try {
      const connection = withSavedModel(await connectReader(key, task.signal));
      if (task.signal.aborted) return;
      if (account) {
        update(task, { connection, saved: false, canRetry: true });
        await account.save(connection.apiKey);
        update(task, { saved: true });
      } else {
        tabConnection.current = connection;
        update(task, { connection, saved: false });
      }
    } catch (error) {
      update(task, { error: error instanceof Error ? error.message : 'Couldn’t connect to TAMU AI.' });
    } finally {
      update(task, { busy: false });
    }
  }

  async function disconnect() {
    const task = begin();
    update(task, { busy: true, error: '', canRetry: false });
    try {
      if (account) await account.remove();
      if (task.signal.aborted) return;
      tabConnection.current = null;
      update(task, { connection: null, saved: false });
    } catch (error) {
      update(task, { error: error instanceof Error ? error.message : 'Could not remove the saved key.' });
    } finally {
      update(task, { busy: false });
    }
  }

  const visible = session.account === account ? session : emptySession(account);
  const retry = async () => {
    if (visible.connection && !visible.saved) return connect(visible.connection.apiKey);
    const task = begin();
    update(task, { busy: true, error: '' });
    await restore(task);
  };
  const selectModel = (model: string) => setSession(previous => {
    if (previous.account !== account || !previous.connection?.models.includes(model)) return previous;
    try { localStorage.setItem(MODEL_KEY, model); } catch { /* not remembered, still used for this tab */ }
    return { ...previous, connection: { ...previous.connection, model } };
  });
  return <ConnectionContext.Provider value={{ ...visible, connect, disconnect, retry, selectModel }}>{children}</ConnectionContext.Provider>;
}

export function TamuConnection() {
  const { account } = useReaderConnection();
  return <KeySettings key={account?.uid ?? 'guest'} />;
}

function KeySettings() {
  const { account, connection, saved, busy, error, canRetry, connect, disconnect, retry, selectModel } = useReaderConnection();
  const [keyInput, setKeyInput] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!keyInput.trim() || busy) return;
    void connect(keyInput.trim());
    setKeyInput('');
  };

  return (
    <details className="guide-connection" open={!!error || undefined}>
      <summary>{connection ? 'TAMU AI is connected' : 'Texas A&M students and staff: use TAMU AI here'}</summary>
      {connection ? (
        <div className="guide-setup">
          <label>Model
            <select className="input" value={connection.model} onChange={event => selectModel(event.target.value)}>
              {connection.models.map(model => <option key={model}>{model}</option>)}
            </select>
          </label>
          <p className="guide-hint">{saved ? 'Your key is saved to your Google account.' : 'Your key is kept until you close this tab.'}</p>
        </div>
      ) : (
        <form className="guide-key-form" onSubmit={submit} autoComplete="off">
          <label htmlFor="tamu-api-key">TAMU API key</label>
          <div className="guide-key-row">
            <input id="tamu-api-key" type="password" className="input" value={keyInput}
              autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={4096}
              onChange={event => setKeyInput(event.target.value)} />
            <button className="btn btn-sm" type="submit" disabled={busy || !keyInput.trim()}>{account ? 'Connect and save' : 'Connect'}</button>
          </div>
          <p className="guide-hint">
            Explains, translates and answers questions without leaving this page. The passages you use go to TAMU AI.{' '}
            {account ? 'Your key is saved to your Google account.' : 'Your key is kept until you close this tab.'}{' '}
            <NewTabLink href="https://docs.tamus.ai/docs/prod/api-tool/create-and-test-api-key/">How to get a key</NewTabLink>
          </p>
        </form>
      )}
      {busy && <p className="guide-hint" role="status">Connecting…</p>}
      {error && <p className="guide-error" role="alert">{error}{canRetry && <> <button type="button" className="link-btn" onClick={() => void retry()} disabled={busy}>Try again</button></>}</p>}
      {(connection || saved) && <button type="button" className="link-btn guide-disconnect" onClick={() => void disconnect()} disabled={busy}>
        {account ? 'Disconnect and delete the saved key' : 'Disconnect'}
      </button>}
    </details>
  );
}
