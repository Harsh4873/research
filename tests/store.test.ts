import { describe, expect, it } from 'vitest';
import {
  createSet,
  defaultData,
  deleteSet,
  exportLibraryJson,
  getProgress,
  hasAccountData,
  libraryUnreadable,
  loadAccountData,
  loadData,
  loadOrAdoptOwnerVaultData,
  memoryStorage,
  nextDataTimestamp,
  readActiveAccountId,
  readLibraryBackup,
  saveAccountData,
  saveData,
  upsertSet,
  withProgress,
  writeActiveAccountId,
} from '../src/lib/store';
import { recordAnswer } from './progress-steps';

describe('persistence round-trip', () => {
  it('starts a fresh signed-out browser with an empty private workspace', () => {
    const storage = memoryStorage();
    expect(readActiveAccountId(storage)).toBeNull();
    expect(loadData(storage)).toEqual({
      version: 1,
      sets: [],
      progress: {},
      tombstones: {},
      theme: 'auto',
    });
  });

  it('saves and reloads sets and progress', () => {
    const storage = memoryStorage();
    let data = defaultData();
    const set = createSet('Bio', '# Bio\n- **ATP**: energy\n', 1000);
    data = upsertSet(data, set);
    data = withProgress(data, set.id, recordAnswer(getProgress(data, set.id), 'card1', true, 2000));
    saveData(data, storage);

    const loaded = loadData(storage);
    expect(loaded.sets).toHaveLength(1);
    expect(loaded.sets[0].title).toBe('Bio');
    expect(loaded.progress[set.id].cards.card1.box).toBe(2);
    expect(loaded.progress[set.id].cards.card1.seen).toBe(1);
  });

  it('reports when the browser refuses to store the library', () => {
    const storage = memoryStorage();
    expect(saveData(defaultData(), storage)).toBe(true);
    expect(saveAccountData('uid', defaultData(), storage)).toBe(true);
    storage.setItem = () => {
      throw new Error('quota');
    };
    expect(saveData(defaultData(), storage)).toBe(false);
    expect(saveAccountData('uid', defaultData(), storage)).toBe(false);
    expect(loadData(storage).sets).toEqual([]);
  });

  it('survives corrupt storage payloads', () => {
    const storage = memoryStorage();
    storage.setItem('recall.data.v1', '{not json');
    expect(loadData(storage)).toEqual(defaultData());
    storage.setItem('recall.data.v1', JSON.stringify({ version: 9, sets: [{ bogus: true }], theme: 'neon' }));
    const loaded = loadData(storage);
    expect(loaded.sets).toEqual([]);
    expect(loaded.theme).toBe('auto');
  });

  it('leaves an unreadable library in place instead of treating it as empty', () => {
    const storage = memoryStorage();
    storage.setItem('recall.data.v1', '{not json');
    expect(libraryUnreadable(null, storage)).toBe(true);
    expect(loadData(storage).sets).toEqual([]);
    expect(storage.getItem('recall.data.v1')).toBe('{not json');
    expect(libraryUnreadable('uid', storage)).toBe(false);
  });

  it('does not copy an unreadable account cache into the shared vault', () => {
    const storage = memoryStorage();
    storage.setItem('recall.data.v1.account.legacy-uid', '{not json');
    const adopted = loadOrAdoptOwnerVaultData(
      'shared-vault',
      'legacy-uid',
      'other-uid',
      defaultData(),
      storage,
    );
    expect(adopted.sets).toEqual([]);
    expect(hasAccountData('shared-vault', storage)).toBe(false);
    expect(storage.getItem('recall.data.v1.account.legacy-uid')).toBe('{not json');
  });

  it('does not copy an unreadable signed-out library into the vault', () => {
    const storage = memoryStorage();
    storage.setItem('recall.data.v1', '{not json');
    loadOrAdoptOwnerVaultData('shared-vault', 'owner-uid', null, defaultData(), storage);
    expect(hasAccountData('shared-vault', storage)).toBe(false);
    expect(storage.getItem('recall.data.v1')).toBe('{not json');
  });

  it('keeps browser-local libraries isolated by account UID', () => {
    const storage = memoryStorage();
    const first = upsertSet(defaultData(), createSet('First', '# First', 1));
    const second = upsertSet(defaultData(), createSet('Second', '# Second', 2));

    saveAccountData('uid-one', first, storage);
    saveAccountData('uid-two', second, storage);
    writeActiveAccountId('uid-two', storage);

    expect(hasAccountData('uid-one', storage)).toBe(true);
    expect(hasAccountData('uid-two', storage)).toBe(true);
    expect(loadAccountData('uid-one', storage).sets[0].title).toBe('First');
    expect(loadAccountData('uid-two', storage).sets[0].title).toBe('Second');
    expect(readActiveAccountId(storage)).toBe('uid-two');
  });

  it('adopts the authenticated legacy account cache into the shared vault once', () => {
    const storage = memoryStorage();
    const legacy = upsertSet(defaultData(), createSet('Legacy reader', '# Kept', 10));
    saveAccountData('legacy-uid', legacy, storage);

    const adopted = loadOrAdoptOwnerVaultData(
      'shared-vault',
      'legacy-uid',
      'legacy-uid',
      legacy,
      storage,
    );
    expect(adopted.sets[0].title).toBe('Legacy reader');

    const laterLegacy = upsertSet(legacy, createSet('Do not replay', '# Old cache', 20));
    expect(loadOrAdoptOwnerVaultData(
      'shared-vault',
      'legacy-uid',
      'legacy-uid',
      laterLegacy,
      storage,
    ).sets).toHaveLength(1);
  });

  it('can recover the authenticated UID cache when another account was last active', () => {
    const storage = memoryStorage();
    const owner = upsertSet(defaultData(), createSet('Owner cache', '# Owner', 10));
    const unrelated = upsertSet(defaultData(), createSet('Other cache', '# Other', 11));
    saveAccountData('owner-uid', owner, storage);

    const adopted = loadOrAdoptOwnerVaultData(
      'shared-vault',
      'owner-uid',
      'other-uid',
      unrelated,
      storage,
    );
    expect(adopted.sets.map((set) => set.title)).toEqual(['Owner cache']);
  });

  it('does not import a local cache tied only to a different legacy account', () => {
    const storage = memoryStorage();
    const unrelated = upsertSet(defaultData(), createSet('Other cache', '# Other', 11));
    const adopted = loadOrAdoptOwnerVaultData(
      'shared-vault',
      'owner-uid',
      'other-uid',
      unrelated,
      storage,
    );
    expect(adopted).toEqual(defaultData());
  });
});

describe('logical mutation clock', () => {
  it('advances past a future set timestamp observed from another device', () => {
    const data = upsertSet(defaultData(), {
      ...createSet('Future', '# Future', 1),
      createdAt: 50_000,
      updatedAt: 80_000,
    });
    expect(nextDataTimestamp(data, 1_000)).toBe(80_001);
  });

  it('also remembers future deletions and progress while offline', () => {
    const data = defaultData();
    data.tombstones.deleted = 90_000;
    data.progress.study = {
      updatedAt: 110_000,
      cards: {
        card: { box: 1, seen: 1, correct: 0, wrong: 1, starred: false, last: 100_000 },
      },
    };
    expect(nextDataTimestamp(data, 1_000)).toBe(110_001);
  });
});

describe('set management and export', () => {
  it('upserts, deletes, and brings papers back from a backup', () => {
    let data = defaultData();
    const set = createSet('Chem', '# Chem', 5);
    data = upsertSet(data, set);
    data = upsertSet(data, { ...set, title: 'Chemistry' });
    expect(data.sets).toHaveLength(1);
    expect(data.sets[0].title).toBe('Chemistry');

    const restored = readLibraryBackup(exportLibraryJson(data.sets, 1_700_000_000_000));
    expect(restored).toEqual([{ title: 'Chemistry', markdown: '# Chem' }]);

    data = withProgress(data, set.id, recordAnswer(getProgress(data, set.id), 'c', true, 6));
    data = deleteSet(data, set.id, 7);
    expect(data.sets).toHaveLength(0);
    expect(data.progress[set.id]).toBeUndefined();
    expect(data.tombstones[set.id]).toBe(7);
  });

  it('reads single papers saved by earlier versions and refuses other files', () => {
    const single = JSON.stringify({ format: 'recall-set', version: 1, title: 'Old paper', markdown: '# Old' });
    expect(readLibraryBackup(single)).toEqual([{ title: 'Old paper', markdown: '# Old' }]);
    expect(() => readLibraryBackup('{"format":"other"}')).toThrow(/isn’t a Paper reader backup/);
    expect(() => readLibraryBackup('not json')).toThrow(/isn’t a Paper reader backup/);
  });

  it('generates distinct ids for different content and times', () => {
    const a = createSet('A', 'alpha', 1);
    const b = createSet('B', 'beta', 2);
    expect(a.id).not.toBe(b.id);
  });
});
