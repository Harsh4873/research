import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../src/lib/markdown';
import { appendPaperNote } from '../src/lib/paper-set';
import { abstractOnlyMarkdown } from '../src/lib/europepmc';
import { findEvidence, guidePassages, plainEnglish } from '../src/lib/paper-guide';

const article = `# Effects of sleep

> Sleep Journal (2020) · Author · PMID 123456

_Keywords: circadian rhythm._

## Methods

### Recruitment

We enrolled 240 adults prior to the study. Participants were randomly assigned to two groups.

## Results

In our cohort, sleep duration was associated with a 4% change in accuracy.

## Discussion

The small sample may limit the applicability of our findings.

## References

### Further reading

A cited paper contains the word zeppelin.`;

describe('guide passages', () => {
  it('keeps citable prose and nested section context and excludes publishing apparatus', () => {
    const annotated = appendPaperNote(article, 'My notes.\n\n## Fake results\n\nSensitive text.');
    const passages = guidePassages(parseMarkdown(annotated));
    expect(passages.map(({ section }) => section)).toEqual(['Methods › Recruitment', 'Results', 'Discussion']);
    expect(passages.map(({ text }) => text).join(' ')).not.toMatch(/Author|PMID|Keywords|zeppelin|sensitive/i);
    expect(new Set(passages.map(({ id }) => id)).size).toBe(passages.length);
  });

  it('uses the text of a structured abstract and skips a metadata-only record', () => {
    const meta = { title: 'Example', authors: ['Pat Doe'], keywords: ['drowsiness'], pmid: '123' };
    const source = (abstract?: string) => parseMarkdown(abstractOnlyMarkdown(meta, abstract, 'PubMed abstract').markdown);
    expect(guidePassages(source())).toEqual([]);
    expect(guidePassages(source('<h4>Background</h4><p>Short sleep is common.</p><h4>Results</h4><p>Errors increased.</p>')).map(({ text }) => text))
      .toEqual(['Background: Short sleep is common.', 'Results: Errors increased.']);
  });

  it('includes unsectioned text and keeps contiguous sentences together without clipping numbers', () => {
    const sentence = 'We enrolled a total of 22 adults.';
    const paragraph = Array(25).fill(sentence).join(' ');
    const chunks = guidePassages(parseMarkdown(paragraph));
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.section === 'Article')).toBe(true);
    expect(chunks.map(({ text }) => text).join(' ')).toEqual(paragraph);
  });
});

describe('plain English', () => {
  it('changes academic wording while keeping negation, magnitudes and uncertainty in context', () => {
    expect(plainEnglish('At baseline, a 4% increase was not associated with improvement (p = 0.72). It may be linked to age.'))
      .toBe('At the start, a 4% increase was not linked to improvement (p = 0.72). It may be linked to age.');
    expect(plainEnglish('The treatment arm utilized surveys prior to screening.'))
      .toBe('The treatment group used surveys before screening.');
  });

  it('preserves ordinary prose and the meaning of statistical significance', () => {
    const text = 'The difference was not statistically significant. More study is needed.';
    expect(plainEnglish(text)).toBe(text);
  });
});

describe('paper questions', () => {
  const passages = guidePassages(parseMarkdown(article));
  it('returns exact source passages for questions about findings, sample size and limitations', () => {
    expect(findEvidence(passages, 'What did they find?')).toEqual([passages[1]]);
    expect(findEvidence(passages, 'What was the sample size?')).toEqual([passages[0]]);
    expect(findEvidence(passages, 'What are the limitations?')).toEqual([passages[2]]);
    expect(findEvidence(passages, 'Does sleep duration change accuracy?')[0]).toBe(passages[1]);
  });

  it('does not use a matching section heading alone for an unrelated topic or unknown sample size', () => {
    expect(findEvidence(passages, 'What were the results for zebras?')).toEqual([]);
    expect(findEvidence(passages, 'What about zeppelins?')).toEqual([]);
    expect(findEvidence(passages, 'Did they?')).toEqual([]);
    expect(findEvidence([{ id: 'p1', section: 'Methods', text: 'The assay measured total variation.' }], 'What was the sample size?')).toEqual([]);
  });
});
