import { describe, expect, it } from 'vitest';
import { glanceIsEmpty, studyAtAGlance, synthesisMarkdown } from '../src/lib/synthesis';

const methods = {
  title: 'Methods',
  text: [
    'We performed Tn-seq on Mycobacterium tuberculosis H37Rv grown in mice.',
    'M. tuberculosis libraries were sequenced and reads mapped with BLAST.',
    'In total, 120 mice and n = 48 clinical isolates were analysed by RNA-seq.',
    'Differences were tested with a two-sided t-test and corrected by Benjamini–Hochberg FDR.',
    'In 2012 patients were not enrolled.',
  ].join(' '),
};

describe('studyAtAGlance', () => {
  const glance = studyAtAGlance([methods, { title: 'References', text: 'Smith et al. used CRISPR in Escherichia coli.' }]);

  it('names the design, organisms, and methods with evidence', () => {
    expect(glance.design.map((item) => item.label)).toEqual(expect.arrayContaining(['Genetic screen', 'Animal model']));
    expect(glance.organisms.find((item) => item.label === 'Mycobacterium tuberculosis')?.count).toBe(2);
    expect(glance.methods.map((item) => item.label)).toEqual(expect.arrayContaining(['Tn-seq', 'RNA-seq', 'BLAST / sequence search']));
    expect(glance.methods.find((item) => item.label === 'Tn-seq')?.evidence).toMatch(/^We performed Tn-seq/);
  });

  it('reads sample sizes but not years', () => {
    const labels = glance.samples.map((item) => item.label);
    expect(labels).toEqual(expect.arrayContaining(['120 mice', 'n = 48']));
    expect(labels.some((label) => label.startsWith('2012'))).toBe(false);
  });

  it('finds the statistics', () => {
    expect(glance.stats.map((item) => item.label)).toEqual(expect.arrayContaining(['t-test', 'Multiple-testing correction']));
  });

  it('ignores the reference list', () => {
    expect(glance.organisms.some((item) => item.label === 'Escherichia coli')).toBe(false);
    expect(glance.methods.some((item) => item.label === 'CRISPR / CRISPRi')).toBe(false);
  });

  it('reports an empty glance for prose with no study', () => {
    expect(glanceIsEmpty(studyAtAGlance([{ title: 'Essay', text: 'Reading is a pleasure.' }]))).toBe(true);
  });
});

describe('synthesisMarkdown', () => {
  it('writes the sections that have content, in order', () => {
    const md = synthesisMarkdown({
      title: 'A paper',
      citation: 'Journal (2024)',
      brief: { verdict: 'It works.', asked: 'Does it work?', did: '', found: 'Yes.', caveat: '' },
      glance: studyAtAGlance([methods]),
      claims: ['We found it works.'],
      numbers: [{ value: 'n = 48', text: 'n = 48 isolates' }],
      sections: [],
      figures: [{ label: 'Figure 1', caption: 'Overview.' }],
    });
    expect(md.startsWith('# A paper\n\nJournal (2024)')).toBe(true);
    expect(md).toContain('## The paper in one pass\n\n> It works.\n\n- **Asked:** Does it work?\n- **Found:** Yes.');
    expect(md.indexOf('## Study at a glance')).toBeLessThan(md.indexOf('## Headline claims'));
    expect(md).toContain('- **Figure 1.** Overview.');
    expect(md).not.toContain('Section by section');
  });
});

describe('studyAtAGlance survey method', () => {
  it('does not read genome survey sequences as a questionnaire', () => {
    const glance = studyAtAGlance([
      { title: 'Divisions', text: 'Genome survey sequences (GSS) are short reads. Surveys of sequences from targeted genes are common.' },
    ]);
    expect(glance.methods.map((item) => item.label)).not.toContain('Survey / questionnaire');
  });

  it('still finds a real questionnaire', () => {
    const glance = studyAtAGlance([{ title: 'Methods', text: 'Participants completed a questionnaire about sleep.' }]);
    expect(glance.methods.map((item) => item.label)).toContain('Survey / questionnaire');
  });
});
