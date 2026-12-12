/** Width limits for the paper tools panel beside the paper. */
export const SIDE_MIN = 300;
export const DOC_MIN = 320;
export const SIDE_STEP = 24;
export const SIDE_WIDTH_KEY = 'research-side-width';

/** Keep the panel readable and leave the paper at least DOC_MIN wide. */
export function sideWidthRange(total: number): { min: number; max: number } {
  const max = Math.max(SIDE_MIN, Math.min(total - DOC_MIN, Math.round(total * 0.75)));
  return { min: SIDE_MIN, max };
}

export function clampSideWidth(width: number, total: number): number {
  const { min, max } = sideWidthRange(total);
  return Math.round(Math.min(max, Math.max(min, width)));
}

export function readSideWidth(): number | null {
  try {
    const value = Number(localStorage.getItem(SIDE_WIDTH_KEY));
    return Number.isFinite(value) && value >= SIDE_MIN && value <= 4000 ? value : null;
  } catch {
    return null;
  }
}

export function saveSideWidth(width: number | null): void {
  try {
    if (width === null) localStorage.removeItem(SIDE_WIDTH_KEY);
    else localStorage.setItem(SIDE_WIDTH_KEY, String(Math.round(width)));
  } catch {
    // Not remembered in private windows; the width still applies until reload.
  }
}
