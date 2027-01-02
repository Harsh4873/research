/**
 * Browser-local reading comfort preferences (article font size, typeface, PDF zoom).
 */

export type ArticleFont = 'serif' | 'sans';

export interface ReadingPrefs {
  fontSize: number;
  font: ArticleFont;
  pdfZoom: number;
}

export const DEFAULT_READING_PREFS: ReadingPrefs = {
  fontSize: 17.5,
  font: 'serif',
  pdfZoom: 1,
};

export const FONT_SIZE_STEPS = [15, 16, 17.5, 19, 21, 23] as const;
export const PDF_ZOOM_STEPS = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75] as const;

const PREFS_KEY = 'paper-reader:prefs.v1';

export function clampFontSize(value: number): number {
  return Math.max(14, Math.min(24, value));
}

export function clampPdfZoom(value: number): number {
  return Math.max(0.6, Math.min(2, Math.round(value * 100) / 100));
}

export function stepOption(steps: readonly number[], current: number, delta: -1 | 1): number {
  let closest = 0;
  for (let i = 1; i < steps.length; i += 1) {
    if (Math.abs(steps[i] - current) < Math.abs(steps[closest] - current)) closest = i;
  }
  const next = Math.max(0, Math.min(steps.length - 1, closest + delta));
  return steps[next];
}

export function loadReadingPrefs(): ReadingPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_READING_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReadingPrefs>;
    return {
      fontSize: typeof parsed.fontSize === 'number' && Number.isFinite(parsed.fontSize)
        ? clampFontSize(parsed.fontSize)
        : DEFAULT_READING_PREFS.fontSize,
      font: parsed.font === 'sans' || parsed.font === 'serif' ? parsed.font : DEFAULT_READING_PREFS.font,
      pdfZoom: typeof parsed.pdfZoom === 'number' && Number.isFinite(parsed.pdfZoom)
        ? clampPdfZoom(parsed.pdfZoom)
        : DEFAULT_READING_PREFS.pdfZoom,
    };
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

export function saveReadingPrefs(prefs: ReadingPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked */
  }
}
