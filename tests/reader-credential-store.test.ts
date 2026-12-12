import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IdTokenResult } from 'firebase/auth';
import { createReaderCredentialStore } from '../src/lib/reader-credential-store';

const googleToken: IdTokenResult = {
  authTime: '', expirationTime: '', issuedAtTime: '', signInSecondFactor: null,
  token: 'test-firebase-id-token', signInProvider: 'google.com', claims: { email: 'test@example.test', email_verified: true },
};
const personalKey = 'test-university-key';

function setup() {
  const session = new AbortController();
  const current = vi.fn(() => true);
  const getIdTokenResult = vi.fn(async () => googleToken);
  const store = createReaderCredentialStore('demo-research', { uid: 'member-a', getIdTokenResult }, session.signal, current);
  return { store, session, current, getIdTokenResult };
}

afterEach(() => vi.unstubAllGlobals());

describe('personal reader credential storage', () => {
  it('reads, updates and deletes one UID document with the current Firebase token', async () => {
    const { store, getIdTokenResult } = setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ fields: { apiKey: { stringValue: personalKey } } }))
      .mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await store.read()).toBe(personalKey);
    await Promise.all([store.save(personalKey), store.remove()]);
    expect(getIdTokenResult).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options.method])).toEqual(
      ['GET', 'PATCH', 'DELETE'].map(method => [
        'https://firestore.googleapis.com/v1/projects/demo-research/databases/(default)/documents/recall_credentials/member-a', method,
      ]),
    );
    for (const [, options] of fetchMock.mock.calls) {
      expect(options).toMatchObject({ headers: { Authorization: 'Bearer test-firebase-id-token' }, redirect: 'error', cache: 'no-store', credentials: 'omit' });
    }
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ fields: { apiKey: { stringValue: personalKey } } });
  });

  it('returns null on an absent document and handles rejected access without exposing a response body', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(personalKey, { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const { store } = setup();
    expect(await store.read()).toBeNull();
    await expect(store.save(personalKey)).rejects.toThrow('Account storage denied access. Sign in with the Google account that owns this key.');
  });

  it('refuses outstanding and queued operations when the account changes', async () => {
    const { store, session, current } = setup();
    const fetchMock = vi.fn().mockImplementation(async () => {
      current.mockReturnValue(false);
      session.abort();
      return Response.json({ fields: { apiKey: { stringValue: personalKey } } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const results = await Promise.allSettled([store.read(), store.save(personalKey), store.remove()]);
    expect(results.map(r => r.status === 'rejected' && r.reason.name)).toEqual(['AbortError', 'AbortError', 'AbortError']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requires verified Google authentication and validates the credential format', async () => {
    const { store, getIdTokenResult } = setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    getIdTokenResult.mockResolvedValueOnce({ ...googleToken, signInProvider: 'password' });
    await expect(store.read()).rejects.toThrow(/verified Google/);
    await expect(store.save('x'.repeat(4097))).rejects.toThrow(/valid TAMU/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
