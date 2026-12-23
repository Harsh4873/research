import { describe, expect, it } from 'vitest';
import { appendPaperNote, listPaperNotes, plainTitle, removePaperNote } from '../src/lib/paper-set';

const paper = '---\ntitle: Sample\n---\n\n# Sample\n\nThe text.\n';

describe('notes on a paper', () => {
  it('lists notes in the order they were added and removes one at a time', () => {
    const one = appendPaperNote(paper, 'Ask about the control group.');
    const two = appendPaperNote(one, 'Compare with the 2021 study.');
    expect(listPaperNotes(paper)).toEqual([]);
    expect(listPaperNotes(two)).toEqual(['Ask about the control group.', 'Compare with the 2021 study.']);
    const left = removePaperNote(two, 0);
    expect(listPaperNotes(left)).toEqual(['Compare with the 2021 study.']);
    expect(left).toContain('The text.');
    expect(removePaperNote(left, 0)).toBe(paper);
  });

  it('shows titles without Markdown marks', () => {
    expect(plainTitle('Resistance in *Mycobacterium tuberculosis* from two  hospitals')).toBe('Resistance in Mycobacterium tuberculosis from two hospitals');
    expect(plainTitle('A plain title')).toBe('A plain title');
  });
});
