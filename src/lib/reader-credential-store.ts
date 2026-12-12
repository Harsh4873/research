import type { User } from 'firebase/auth';

export interface ReaderCredentialStore {
  uid: string;
  read(): Promise<string | null>;
  save(apiKey: string): Promise<void>;
  remove(): Promise<void>;
}

/** Firestore's REST API keeps credential documents out of the paper library's persistent IndexedDB cache. */
export function createReaderCredentialStore(
  projectId: string,
  user: Pick<User, 'uid' | 'getIdTokenResult'>,
  session: AbortSignal,
  isCurrent: () => boolean,
): ReaderCredentialStore {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/recall_credentials/${encodeURIComponent(user.uid)}`;
  // Keep reads and writes in invocation order, including a removal following a save.
  let pending: Promise<void> = Promise.resolve();

  function checkSession() {
    if (session.aborted || !isCurrent()) throw new DOMException('The Google account changed.', 'AbortError');
  }

  async function request(method: 'GET' | 'PATCH' | 'DELETE', apiKey?: string): Promise<string | null> {
    checkSession();
    const token = await user.getIdTokenResult().catch(() => { throw new Error('Google could not verify this session. Sign in again.'); });
    checkSession();
    if (token.signInProvider !== 'google.com' || token.claims.email_verified !== true || typeof token.claims.email !== 'string') {
      throw new Error('Sign in with a verified Google account to manage your saved TAMU key.');
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${token.token}`, ...(method === 'PATCH' && { 'Content-Type': 'application/json' }) },
        ...(method === 'PATCH' && { body: JSON.stringify({ fields: { apiKey: { stringValue: apiKey } } }) }),
        signal: typeof AbortSignal.any === 'function' ? AbortSignal.any([session, AbortSignal.timeout(30000)]) : session,
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      });
    } catch {
      checkSession();
      throw new Error('Could not reach account storage. Check your connection and try again.');
    }
    checkSession();
    if (response.status === 404 && method !== 'PATCH') return null;
    if (response.status === 401 || response.status === 403) {
      throw new Error('Account storage denied access. Sign in with the Google account that owns this key.');
    }
    if (!response.ok) throw new Error(`Account storage is unavailable (HTTP ${response.status}). Try again.`);
    if (method !== 'GET') return null;
    const document = await response.json().catch(() => { throw new Error('The saved TAMU key could not be read. Try saving it again.'); });
    checkSession();
    const key = document?.fields?.apiKey?.stringValue;
    if (typeof key !== 'string' || !key.length || key.length > 4096 || /\s/.test(key)) {
      throw new Error('The saved TAMU key is invalid. Enter it again.');
    }
    return key;
  }

  function queue<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation);
    pending = next.then(() => undefined, () => undefined);
    return next;
  }

  return {
    uid: user.uid,
    read: () => queue(() => request('GET')),
    save: async apiKey => {
      if (!apiKey || apiKey.length > 4096 || /\s/.test(apiKey)) throw new Error('Enter a valid TAMU API key to save.');
      await queue(() => request('PATCH', apiKey));
    },
    remove: async () => { await queue(() => request('DELETE')); },
  };
}
