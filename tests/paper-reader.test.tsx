import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PaperReader } from '../src/components/PaperReader';
import { extractStudyMaterial } from '../src/lib/extract';
import { createPaperSet } from '../src/lib/paper-set';

import { DEFAULT_READING_PREFS } from '../src/lib/reading-prefs';

const markdown = '# Sample paper\n\n## Results\n\nAt baseline, the survey included 128 participants.';
const noop = vi.fn();

function reader(bytes: ArrayBuffer | null, source = markdown, mode: 'explain' | 'notes' = 'explain') {
  return renderToStaticMarkup(
    <PaperReader set={createPaperSet('Sample', source, 1)} material={extractStudyMaterial(source)}
      mode={mode} onNavigate={noop} onBack={noop} backLabel="Papers" onSaveMarkdown={noop}
      onAddNote={noop} onUpdateNote={noop} onRemoveNote={noop} onSaveTags={noop} onDelete={noop}
      pdfBytes={bytes} pdfStatus={bytes ? 'ready' : 'missing'} onAttachPdf={noop}
      prefs={DEFAULT_READING_PREFS} onPrefsChange={noop} />,
  );
}

describe('opening a paper', () => {
  it('chooses the original PDF with the explanation open in the sidebar', () => {
    const html = reader(new ArrayBuffer(8));
    expect(html).toContain('Opening the PDF…');
    expect(html).toMatch(/<aside[^>]*aria-label="Paper tools"[\s\S]+Highlight text in the paper, or pick a passage[\s\S]+At the start, the survey included 128 participants/);
    expect(html).toContain('<label for="tamu-api-key">TAMU API key</label>');
    expect(html).toContain('id="tamu-api-key" type="password"');
  });

  it('opens the available article text when the PDF is missing', () => {
    const html = reader(null, '---\nsource: PubMed abstract\ntags: tb, methods\n---\n# Sample\n\n## Abstract\n\nThe authors observed a difference.');
    expect(html).toContain('class="article-pane ');
    expect(html).toContain('Only the abstract is free to read.');
    expect(html).toContain('The authors observed a difference.');
    expect(html).toContain('Highlight text in the paper, or pick a passage');
    expect(html).toContain('aria-label="Text size and style"');
    expect(html).toContain('aria-label="Remove tag tb"');
  });

  it('renders note edit, quote jump, and export controls in Notes', () => {
    const html = reader(
      null,
      '# Sample\n\n## Results\n\nSurvival rose.\n\n## Added notes\n\n> "Survival rose by 18%." (p. 2)\n',
      'notes',
    );
    expect(html).toContain('Copy notes');
    expect(html).toContain('Save notes');
    expect(html).toContain('Show in paper');
    expect(html).toContain('>Edit</button>');
  });
});
