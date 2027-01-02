import { describe, expect, it } from 'vitest';
import { paperIdentities, paperTags, parsePaperTags, setPaperTags } from '../src/lib/paper-set';

describe('paper tags', () => {
  it('parses and deduplicates tags case-insensitively', () => {
    expect(parsePaperTags('Methods, tb, methods , Review')).toEqual(['Methods', 'tb', 'Review']);
    expect(parsePaperTags('')).toEqual([]);
  });

  it('writes, updates, and removes tags without disturbing front matter or body', () => {
    const base = '---\ntitle: Sample\npmid: "123"\n---\n\n# Sample\n\nBody text.\n';
    const tagged = setPaperTags(base, ['methods', 'TB', 'methods']);
    expect(tagged).toContain('pmid: "123"');
    expect(tagged).toContain('tags: methods, TB');
    expect(tagged).toContain('# Sample\n\nBody text.');
    expect(paperTags(tagged)).toEqual(['methods', 'TB']);

    const quoted = setPaperTags(base, ['group: a', 'priority']);
    expect(quoted).toContain('tags: "group: a, priority"');
    expect(paperTags(quoted)).toEqual(['group: a', 'priority']);

    const cleared = setPaperTags(tagged, []);
    expect(cleared).not.toContain('tags:');
    expect(paperTags(cleared)).toEqual([]);
  });

  it('adds front matter when missing and removes nothing when empty', () => {
    const plain = '# Just a title\n\nBody.\n';
    expect(setPaperTags(plain, [])).toBe(plain);
    const tagged = setPaperTags(plain, ['reading']);
    expect(tagged).toBe('---\ntags: reading\n---\n\n# Just a title\n\nBody.\n');
    expect(paperTags(tagged)).toEqual(['reading']);
  });
});

describe('paperIdentities', () => {
  it('returns every normalized identifier key and falls back to title', () => {
    expect(paperIdentities({ pmid: '123', pmcid: 'pmc456', doi: 'https://doi.org/10.1/ABC' })).toEqual([
      'pmid:123',
      'pmcid:PMC456',
      'doi:10.1/abc',
    ]);
    expect(paperIdentities({ title: 'Hello, World!' })).toEqual(['title:hello world']);
  });
});
