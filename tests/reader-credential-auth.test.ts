import { expect, it, vi } from 'vitest';
import { startCloud, type ReaderCredentialStore } from '../src/lib/cloud';

const auth = vi.hoisted(() => ({
  currentUser: null as ReturnType<typeof testUser> | null,
  app: { options: { projectId: 'demo-research' } },
}));
const mocks = vi.hoisted(() => ({
  onAuthStateChanged: vi.fn(), membership: vi.fn(), signOut: vi.fn().mockResolvedValue(undefined), signInWithPopup: vi.fn(),
}));
vi.mock('../src/firebase', () => ({
  authPersistenceReady: Promise.resolve(), firebaseAuth: auth, googleProvider: {}, recallFirestore: {},
}));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: mocks.onAuthStateChanged, getRedirectResult: async () => null,
  signOut: mocks.signOut, signInWithPopup: mocks.signInWithPopup, signInWithRedirect: vi.fn(),
}));
vi.mock('../src/owner-vault', () => ({ resolveOwnerVault: mocks.membership }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), doc: vi.fn(), onSnapshot: () => () => {}, setDoc: vi.fn() }));

function testUser(uid: string) {
  return { uid, email: uid + '@example.test', emailVerified: true, getIdTokenResult: async () => ({
    signInProvider: 'google.com', claims: { email_verified: true, email: uid + '@example.test' },
  }) };
}

it('exposes a personal credential store only after a current member signs in and revokes it through switch and sign-out', async () => {
  const received = vi.fn<(store: ReaderCredentialStore | null) => void>();
  const engine = startCloud({ onCredentialStore: received, onStatus: vi.fn(), onAccount: vi.fn(), onRemote: vi.fn() });
  await vi.waitFor(() => expect(mocks.onAuthStateChanged).toHaveBeenCalledOnce());
  const authChange = mocks.onAuthStateChanged.mock.calls[0][1];
  const change = (user: ReturnType<typeof testUser> | null) => { auth.currentUser = user; authChange(user); };
  const userA = testUser('account-a');
  const userB = testUser('account-b');

  let grantStaleMembership!: () => void;
  mocks.membership.mockImplementationOnce(() => new Promise(resolve => {
    grantStaleMembership = () => resolve({ vaultId: 'shared-research-vault' });
  }));
  change(userA);
  await vi.waitFor(() => expect(mocks.membership).toHaveBeenCalledTimes(1));
  expect(received.mock.lastCall?.[0]).toBeNull();
  change(null);
  grantStaleMembership();
  await Promise.resolve();
  expect(received.mock.calls.every(([value]) => value === null)).toBe(true);

  mocks.membership.mockRejectedValueOnce(new Error('No active membership'));
  change(userB);
  await vi.waitFor(() => expect(mocks.membership).toHaveBeenCalledTimes(2));
  expect(received.mock.lastCall?.[0]).toBeNull();
  mocks.membership.mockResolvedValue({ vaultId: 'shared-research-vault' });
  change(userA);
  await vi.waitFor(() => expect(received.mock.lastCall?.[0]?.uid).toBe(userA.uid));
  const old = received.mock.lastCall![0]!;
  const switching = engine.switchAccount();
  expect(received.mock.lastCall?.[0]).toBeNull();
  await expect(old.read()).rejects.toMatchObject({ name: 'AbortError' });
  await switching;
  change(userB);
  await vi.waitFor(() => expect(received.mock.lastCall?.[0]?.uid).toBe(userB.uid));
  const next = received.mock.lastCall![0]!;
  await engine.signOut();
  // If another tab signs in while Research Sync is disabled, the old listener is still registered.
  change(userA);
  expect(received.mock.lastCall?.[0]).toBeNull();
  await expect(next.read()).rejects.toMatchObject({ name: 'AbortError' });
});
