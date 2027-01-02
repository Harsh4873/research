import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_READING_PREFS,
  FONT_SIZE_STEPS,
  PDF_ZOOM_STEPS,
  clampFontSize,
  clampPdfZoom,
  loadReadingPrefs,
  saveReadingPrefs,
  stepOption,
} from '../src/lib/reading-prefs';

function mockLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const mock = {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { store.set(key, value); }),
    removeItem: vi.fn((key: string) => { store.delete(key); }),
    clear: vi.fn(() => { store.clear(); }),
  };
  vi.stubGlobal('localStorage', mock);
  return { store, mock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reading preferences', () => {
  it('clamps font size and zoom to safe bounds', () => {
    expect(clampFontSize(10)).toBe(14);
    expect(clampFontSize(32)).toBe(24);
    expect(clampFontSize(18)).toBe(18);
    expect(clampPdfZoom(0.2)).toBe(0.6);
    expect(clampPdfZoom(3)).toBe(2);
    expect(clampPdfZoom(1.154)).toBe(1.15);
  });

  it('steps through configured options cleanly', () => {
    expect(stepOption(FONT_SIZE_STEPS, 17.5, 1)).toBe(19);
    expect(stepOption(FONT_SIZE_STEPS, 17.5, -1)).toBe(16);
    expect(stepOption(FONT_SIZE_STEPS, 15, -1)).toBe(15);
    expect(stepOption(PDF_ZOOM_STEPS, 1.75, 1)).toBe(1.75);
    expect(stepOption(PDF_ZOOM_STEPS, 1.02, 1)).toBe(1.15);
  });

  it('saves, loads, and falls back gracefully on bad storage', () => {
    mockLocalStorage();
    expect(loadReadingPrefs()).toEqual(DEFAULT_READING_PREFS);
    saveReadingPrefs({ fontSize: 21, font: 'sans', pdfZoom: 1.3 });
    expect(loadReadingPrefs()).toEqual({ fontSize: 21, font: 'sans', pdfZoom: 1.3 });

    mockLocalStorage({ 'paper-reader:prefs.v1': '{broken' });
    expect(loadReadingPrefs()).toEqual(DEFAULT_READING_PREFS);

    mockLocalStorage({ 'paper-reader:prefs.v1': JSON.stringify({ fontSize: 99, font: 'mono', pdfZoom: 0.1 }) });
    expect(loadReadingPrefs()).toEqual({ fontSize: 24, font: 'serif', pdfZoom: 0.6 });
  });
});
