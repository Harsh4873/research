import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deleteReadingState,
  formatReadingProgress,
  readReadingState,
  readReadingStates,
  saveReadingState,
} from '../src/lib/reading-state';

function mockLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
  });
  return store;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reading state', () => {
  it('saves, merges, reads all, and deletes progress per paper', () => {
    mockLocalStorage();
    saveReadingState('paper-a', { articleProgress: 0.42 });
    saveReadingState('paper-a', { pdfPage: 3, pdfPages: 12 });
    expect(readReadingState('paper-a')).toMatchObject({ articleProgress: 0.42, pdfPage: 3, pdfPages: 12 });
    expect(Object.keys(readReadingStates())).toEqual(['paper-a']);
    deleteReadingState('paper-a');
    expect(readReadingState('paper-a')).toBeNull();
  });

  it('sanitizes invalid entries from storage', () => {
    mockLocalStorage({
      'paper-reader:reading-state.v1': JSON.stringify({
        'paper-b': { articleProgress: 4, pdfPage: 0, pdfPages: -2, updatedAt: 10 },
      }),
    });
    expect(readReadingState('paper-b')).toEqual({ articleProgress: 1, updatedAt: 10 });
  });

  it('formats plain-English progress labels', () => {
    expect(formatReadingProgress(null)).toBeNull();
    expect(formatReadingProgress({ pdfPage: 1, pdfPages: 8, updatedAt: 1 })).toBeNull();
    expect(formatReadingProgress({ pdfPage: 4, pdfPages: 12, updatedAt: 1 })).toBe('Page 4 of 12');
    expect(formatReadingProgress({ pdfPage: 12, pdfPages: 12, updatedAt: 1 })).toBe('Finished');
    expect(formatReadingProgress({ articleProgress: 0.03, updatedAt: 1 })).toBeNull();
    expect(formatReadingProgress({ articleProgress: 0.56, updatedAt: 1 })).toBe('56% read');
    expect(formatReadingProgress({ articleProgress: 0.96, updatedAt: 1 })).toBe('Finished');
  });
});
