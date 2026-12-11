import { describe, expect, it } from 'vitest';
import { questionContext, chatPassages, handoffPrompt } from '../src/lib/reader-chat';

describe('source context for the reader assistant', () => {
  it('includes the selected text and matching evidence before sampling other sections', () => {
    const passages = Array.from({ length: 35 }, (_, i) => ({ id: String(i), section: 'Section ' + i, text: 'Passage ' + i }));
    const selected = { id: 'selection', section: 'Selection · page 8', text: 'A selected line.' };
    const context = questionContext(passages, [passages[34], passages[33], passages[0]], selected);
    expect(context).toHaveLength(12);
    expect(new Set(context.map(p => p.text)).size).toBe(12);
    expect(context.slice(0, 3)).toEqual([selected, passages[34], passages[33]]);
    const prompt = handoffPrompt('ask', 'Which groups improved?', chatPassages(context));
    expect(prompt).toContain('[1] Selection · page 8\nA selected line.');
    expect(prompt).toContain('[2] Section 34\nPassage 34');
    expect(prompt).toContain('Which groups improved?');
  });
});
