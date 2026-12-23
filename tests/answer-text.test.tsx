import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnswerText, answerBlocks } from '../src/components/AnswerText';
import { handoffPrompt, requestAnswer, TASK_INSTRUCTIONS } from '../src/lib/reader-chat';
import { clampSideWidth, sideWidthRange, SIDE_MIN } from '../src/lib/side-width';
import { PaperReader } from '../src/components/PaperReader';
import { extractStudyMaterial } from '../src/lib/extract';
import { createPaperSet } from '../src/lib/paper-set';

const sample = [
  '**In one sentence:** People with diabetes get drug-resistant TB more often.',
  '',
  '## Key terms',
  '- **Odds ratio (OR)**: how much more likely something is in one group.',
  '- **MDR-TB**: TB that resists the two main drugs.',
  '',
  '### Check yourself',
  'Why might diabetes matter?',
  'Answer: It may change the metabolism the bacteria rely on.',
].join('\n');

describe('assistant answers', () => {
  it('renders Markdown as headings, lists and bold text instead of raw symbols', () => {
    const html = renderToStaticMarkup(<AnswerText text={sample} />);
    expect(html).not.toContain('##');
    expect(html).not.toContain('**');
    expect(html).toContain('<h4 class="answer-heading"><span>Key terms</span></h4>');
    expect(html).toMatch(/<ul><li><strong>Odds ratio \(OR\)<\/strong><span>: how much more likely/);
    expect(html).toContain('<strong>In one sentence:</strong>');
  });

  it('hides the self-check answer behind a reveal', () => {
    const html = renderToStaticMarkup(<AnswerText text={sample} />);
    expect(html).toMatch(/<p><span>Why might diabetes matter\?<\/span><\/p><details class="answer-reveal"><summary>Show answer<\/summary><p><span>It may change/);
  });

  it('never renders HTML, images or script links from the model', () => {
    const html = renderToStaticMarkup(<AnswerText text={'<img src=x onerror=alert(1)> ![x](https://evil.example/p.png) [click](javascript:alert(1))'} />);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;img');
    expect(answerBlocks('---\ntitle: x\n---\nHello')).not.toHaveLength(0);
  });

  it('turns excerpt numbers into buttons only when they match a supplied excerpt', () => {
    const onCite = vi.fn();
    const html = renderToStaticMarkup(<AnswerText text={'Yes, about twice the odds [1, 2]. See also [9].'} citations={2} onCite={onCite} />);
    expect(html.match(/class="answer-cite"/g)).toHaveLength(2);
    expect(html).toContain('[9]');
  });
});

describe('learning prompts', () => {
  it('asks for a short, structured explanation with defined terms and a self-check', () => {
    expect(TASK_INSTRUCTIONS.explain).toMatch(/under 220 words/);
    expect(TASK_INSTRUCTIONS.explain).toMatch(/### Key terms[\s\S]+### What it says[\s\S]+### Check yourself/);
    expect(TASK_INSTRUCTIONS.ask).toMatch(/direct answer/);
  });

  it('sends the same layout in the live request and the copy-paste prompt', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: 'ok' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const model = 'protected.Claude-Opus-5';
    const passages = [{ label: '[1] Abstract', text: 'Diabetes doubles the risk of tuberculosis.' }];
    await requestAnswer({ apiKey: 'k', models: [model], model }, 'explain', passages, '', new AbortController().signal);
    const system = JSON.parse(fetchMock.mock.calls[0][1].body).messages[0].content as string;
    expect(system).toContain(TASK_INSTRUCTIONS.explain);
    expect(system).toMatch(/No tables, no HTML/);
    expect(handoffPrompt('explain', '', passages)).toContain(TASK_INSTRUCTIONS.explain);
    vi.unstubAllGlobals();
  });
});

describe('resizable paper tools panel', () => {
  it('keeps the panel readable and leaves room for the paper', () => {
    expect(clampSideWidth(100, 1400)).toBe(SIDE_MIN);
    expect(clampSideWidth(5000, 1400)).toBe(1400 - 350);
    expect(clampSideWidth(700, 1400)).toBe(700);
    expect(sideWidthRange(700).max).toBe(380);
    expect(sideWidthRange(500).max).toBe(SIDE_MIN);
  });

  it('puts a keyboard-reachable resize handle on the panel edge', () => {
    const source = '# Sample\n\n## Results\n\nText.';
    const html = renderToStaticMarkup(
      <PaperReader set={createPaperSet('Sample', source, 1)} material={extractStudyMaterial(source)}
        mode="explain" onNavigate={vi.fn()} onBack={vi.fn()} backLabel="Papers" onSaveMarkdown={vi.fn()}
        onAddNote={vi.fn()} onRemoveNote={vi.fn()} onDelete={vi.fn()} pdfBytes={null}
        pdfStatus="missing" onAttachPdf={vi.fn()} />,
    );
    expect(html).toMatch(/<aside[^>]*class="reader-side"[^>]*><div class="side-resizer" role="separator" aria-orientation="vertical"[^>]*tabindex="0"/);
  });
});
