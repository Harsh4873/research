/**
 * Local-only reading progress for each paper so reopening resumes where you stopped.
 * Kept separate from synced paper data so no schema or Firestore rule change is needed.
 */

export interface ReadingState {
  /** Scroll fraction (0 to 1) in Article text. */
  articleProgress?: number;
  /** 1-based last viewed page in Original PDF. */
  pdfPage?: number;
  /** Total page count of the PDF when last viewed. */
  pdfPages?: number;
  updatedAt: number;
}

export type ReadingStateMap = Record<string, ReadingState>;

const STORAGE_KEY = 'paper-reader:reading-state.v1';
const MAX_ENTRIES = 200;

function readAll(): ReadingStateMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: ReadingStateMap = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof entry !== 'object' || entry === null) continue;
      const r = entry as Record<string, unknown>;
      const state: ReadingState = {
        updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
      };
      if (typeof r.articleProgress === 'number' && Number.isFinite(r.articleProgress)) {
        state.articleProgress = Math.max(0, Math.min(1, r.articleProgress));
      }
      if (typeof r.pdfPage === 'number' && Number.isInteger(r.pdfPage) && r.pdfPage >= 1) {
        state.pdfPage = r.pdfPage;
      }
      if (typeof r.pdfPages === 'number' && Number.isInteger(r.pdfPages) && r.pdfPages >= 1) {
        state.pdfPages = r.pdfPages;
      }
      out[id] = state;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAll(map: ReadingStateMap): void {
  try {
    const entries = Object.entries(map).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage blocked or full */
  }
}

export function readReadingStates(): ReadingStateMap {
  return readAll();
}

export function readReadingState(setId: string): ReadingState | null {
  if (!setId) return null;
  return readAll()[setId] ?? null;
}

export function saveReadingState(
  setId: string,
  patch: Partial<Omit<ReadingState, 'updatedAt'>>,
): void {
  if (!setId) return;
  const all = readAll();
  const prev = all[setId] ?? { updatedAt: 0 };
  all[setId] = {
    ...prev,
    ...patch,
    updatedAt: Date.now(),
  };
  writeAll(all);
}

export function deleteReadingState(setId: string): void {
  if (!setId) return;
  const all = readAll();
  if (!(setId in all)) return;
  delete all[setId];
  writeAll(all);
}

/** Format a short plain-English reading progress label for a library card. */
export function formatReadingProgress(state: ReadingState | null | undefined): string | null {
  if (!state) return null;
  if (state.pdfPage && state.pdfPages && state.pdfPages > 1) {
    if (state.pdfPage >= state.pdfPages) return 'Finished';
    if (state.pdfPage > 1) return `Page ${state.pdfPage} of ${state.pdfPages}`;
  }
  if (typeof state.articleProgress === 'number') {
    const pct = Math.round(state.articleProgress * 100);
    if (pct >= 95) return 'Finished';
    if (pct >= 5) return `${pct}% read`;
  }
  return null;
}
