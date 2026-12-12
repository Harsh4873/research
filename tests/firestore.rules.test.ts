import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFile } from 'node:fs/promises';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'demo-research';
const OWNER_UID = 'recall-owner';
const TEST_EMAIL = 'user.one@example.com';
const EMULATOR_ADDRESS = process.env.FIRESTORE_EMULATOR_HOST;

function authorizedContext(
  environment: RulesTestEnvironment,
  uid = OWNER_UID,
  overrides: Record<string, unknown> = {},
): RulesTestContext {
  return environment.authenticatedContext(uid, {
    email: TEST_EMAIL,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
    ...overrides,
  });
}

function validSet(overrides: Record<string, unknown> = {}) {
  return {
    id: 'set-1',
    title: 'Cell Biology',
    markdown: '# Cell Biology\n\n- **ATP**: energy currency\n',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function validProgress(overrides: Record<string, unknown> = {}) {
  return {
    setId: 'set-1',
    cards: { abc123: { box: 2, seen: 1, correct: 1, wrong: 0, starred: false, last: 1000 } },
    updatedAt: 1000,
    ...overrides,
  };
}

describe.skipIf(!EMULATOR_ADDRESS)('recall Firestore security rules', () => {
  let env: RulesTestEnvironment;

  const setDocRef = (context: RulesTestContext, uid = OWNER_UID, setId = 'set-1') =>
    doc(context.firestore(), 'recall_users', uid, 'sets', setId);
  const progressDocRef = (context: RulesTestContext, uid = OWNER_UID, setId = 'set-1') =>
    doc(context.firestore(), 'recall_users', uid, 'progress', setId);

  beforeAll(async () => {
    const [host, rawPort] = EMULATOR_ADDRESS!.split(':');
    const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { host, port: Number(rawPort), rules },
    });
  });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'owner_vault_members', OWNER_UID), {
        vaultId: OWNER_UID, schemaVersion: 1, status: 'active', legacyWritesEnabled: false,
      });
    });
  });

  afterEach(async () => env.clearFirestore());
  afterAll(async () => env.cleanup());

  describe('personal TAMU credentials', () => {
    const credential = (ctx: RulesTestContext, uid = OWNER_UID) =>
      doc(ctx.firestore(), 'recall_credentials', uid);
    const sample = { apiKey: 'sample-test-value' };

    it('allows the active member to create, get, replace, and delete their key, and denies lists', async () => {
      const ctx = authorizedContext(env);
      const ref = credential(ctx);
      await assertSucceeds(setDoc(ref, sample));
      await assertSucceeds(getDoc(ref));
      await assertSucceeds(setDoc(ref, { apiKey: 'x'.repeat(4096) }));
      await assertFails(getDocs(collection(ctx.firestore(), 'recall_credentials')));
      await assertSucceeds(deleteDoc(ref));
    });

    it('rejects malformed documents on create and update', async () => {
      const ref = credential(authorizedContext(env));
      const invalid = [{}, { apiKey: '' }, { apiKey: 12 }, { apiKey: 'x'.repeat(4097) }, { ...sample, extra: true }];
      for (const value of invalid) await assertFails(setDoc(ref, value));
      await assertSucceeds(setDoc(ref, sample));
      for (const value of invalid) await assertFails(setDoc(ref, value));
    });

    it('isolates keys of two active Google accounts in the same vault', async () => {
      const otherUid = 'second-member';
      await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'owner_vault_members', otherUid), {
        vaultId: OWNER_UID, schemaVersion: 1, status: 'active', legacyWritesEnabled: false,
      }));
      const other = authorizedContext(env, otherUid);
      await assertFails(setDoc(credential(other), sample));
      await assertSucceeds(setDoc(credential(authorizedContext(env)), sample));
      await assertSucceeds(setDoc(credential(other, otherUid), sample));
      await assertFails(getDoc(credential(other)));
      await assertFails(setDoc(credential(other), { apiKey: 'changed' }));
      await assertFails(deleteDoc(credential(other)));
    });

    it('denies missing, inactive, unverified, or non-Google memberships', async () => {
      const inactive = 'migrating-member';
      await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'owner_vault_members', inactive), {
        vaultId: OWNER_UID, schemaVersion: 1, status: 'migrating', legacyWritesEnabled: true,
      }));
      const refs = [
        credential(env.unauthenticatedContext()),
        credential(authorizedContext(env, 'outsider'), 'outsider'),
        credential(authorizedContext(env, inactive), inactive),
        credential(authorizedContext(env, OWNER_UID, { email_verified: false })),
        credential(authorizedContext(env, OWNER_UID, { firebase: { sign_in_provider: 'password' } })),
      ];
      for (const ref of refs) {
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, sample));
        await assertFails(deleteDoc(ref));
      }
    });
  });

  describe('sets', () => {
    it('lets the owner create, read, and update a valid set', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(setDocRef(context), validSet()));
      await assertSucceeds(getDoc(setDocRef(context)));
      await assertSucceeds(setDoc(setDocRef(context), validSet({ updatedAt: 2000, markdown: '# Edited' })));
    });

    it('accepts a valid tombstone and rejects malformed ones', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(setDocRef(context), validSet()));
      await assertFails(
        setDoc(setDocRef(context), validSet({ updatedAt: 2000, deleted: true })), // missing deletedAt
      );
      await assertSucceeds(
        setDoc(setDocRef(context), validSet({ markdown: '', updatedAt: 2000, deleted: true, deletedAt: 2000 })),
      );
    });

    it('rejects unknown fields, mismatched ids, and wrong types', async () => {
      const context = authorizedContext(env);
      await assertFails(setDoc(setDocRef(context), validSet({ extra: 'nope' })));
      await assertFails(setDoc(setDocRef(context), validSet({ id: 'other-id' })));
      await assertFails(setDoc(setDocRef(context), validSet({ updatedAt: '1000' })));
      await assertFails(setDoc(setDocRef(context), validSet({ title: '' })));
    });

    it('blocks createdAt rewrites and updatedAt regressions', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(setDocRef(context), validSet({ updatedAt: 5000 })));
      await assertFails(setDoc(setDocRef(context), validSet({ createdAt: 1, updatedAt: 6000 })));
      await assertFails(setDoc(setDocRef(context), validSet({ updatedAt: 4000 })));
    });

    it('denies an unapproved verified Google account a Firebase workspace', async () => {
      const secondUid = 'second-recall-user';
      const secondUser = authorizedContext(env, secondUid, { email: 'someone@example.com' });
      await assertFails(setDoc(setDocRef(secondUser, secondUid), validSet()));
      await assertFails(getDoc(setDocRef(secondUser, secondUid)));
    });

    it('denies other uids, unverified emails, non-Google providers, and signed-out access', async () => {
      const owner = authorizedContext(env);
      await assertSucceeds(setDoc(setDocRef(owner), validSet()));

      const otherUid = authorizedContext(env, 'someone-else');
      await assertFails(getDoc(setDocRef(otherUid, OWNER_UID)));
      const unverified = authorizedContext(env, OWNER_UID, { email_verified: false });
      await assertFails(getDoc(setDocRef(unverified)));
      const passwordProvider = authorizedContext(env, OWNER_UID, {
        firebase: { sign_in_provider: 'password' },
      });
      await assertFails(getDoc(setDocRef(passwordProvider)));
      const anonymous = env.unauthenticatedContext();
      await assertFails(getDoc(doc(anonymous.firestore(), 'recall_users', OWNER_UID, 'sets', 'set-1')));
    });

    it('does not allow hard deletes of set documents', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(setDocRef(context), validSet()));
      await assertFails(deleteDoc(setDocRef(context)));
    });
  });

  describe('progress', () => {
    it('lets the owner create, update, and delete progress', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(progressDocRef(context), validProgress()));
      await assertSucceeds(setDoc(progressDocRef(context), validProgress({ updatedAt: 2000, bestMatchMs: 8000 })));
      await assertSucceeds(deleteDoc(progressDocRef(context)));
    });

    it('rejects updatedAt regressions, id mismatches, and bad shapes', async () => {
      const context = authorizedContext(env);
      await assertSucceeds(setDoc(progressDocRef(context), validProgress({ updatedAt: 5000 })));
      await assertFails(setDoc(progressDocRef(context), validProgress({ updatedAt: 4000 })));
      await assertFails(setDoc(progressDocRef(context), validProgress({ setId: 'other', updatedAt: 6000 })));
      await assertFails(setDoc(progressDocRef(context), validProgress({ updatedAt: 6000, bestMatchMs: 0 })));
      await assertFails(setDoc(progressDocRef(context), validProgress({ updatedAt: 6000, extra: true })));
    });

    it('denies access for other uids', async () => {
      const owner = authorizedContext(env);
      await assertSucceeds(setDoc(progressDocRef(owner), validProgress()));
      const other = authorizedContext(env, 'someone-else');
      await assertFails(getDoc(progressDocRef(other, OWNER_UID)));
      await assertFails(setDoc(progressDocRef(other, OWNER_UID), validProgress({ updatedAt: 9000 })));
    });
  });
});
