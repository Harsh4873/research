// Steps a study session through its states, to give the sync tests realistic progress to merge.
import type { CardProgress, SetProgress } from '../src/model';
import { emptyCardProgress } from '../src/model';

/**
 * Mastery ladder update: a correct answer climbs one box (unseen jumps to
 * "almost"), a wrong answer drops back to "learning".
 */
export function recordAnswer(progress: SetProgress, cardId: string, correct: boolean, now: number): SetProgress {
  const card = progress.cards[cardId] ?? emptyCardProgress();
  const box = correct ? (Math.min(3, Math.max(1, card.box) + 1) as CardProgress['box']) : 1;
  return {
    ...progress,
    cards: {
      ...progress.cards,
      [cardId]: {
        ...card,
        box,
        seen: card.seen + 1,
        correct: card.correct + (correct ? 1 : 0),
        wrong: card.wrong + (correct ? 0 : 1),
        last: now,
      },
    },
  };
}

export function toggleStar(progress: SetProgress, cardId: string, now: number): SetProgress {
  const card = progress.cards[cardId] ?? emptyCardProgress();
  return { ...progress, cards: { ...progress.cards, [cardId]: { ...card, starred: !card.starred, last: now } } };
}

/** Stamp a progress-only mutation (for example a faster matching time). */
export function recordBestMatch(progress: SetProgress, bestMatchMs: number, updatedAt: number): SetProgress {
  return { ...progress, bestMatchMs, updatedAt };
}
