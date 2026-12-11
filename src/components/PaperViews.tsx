import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Microscope,
  FileDown,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Hash,
  Image,
  Quote,
  Search,
  Sigma,
  Table2,
  Target,
  FlaskConical,
  CircleCheck,
  AlertTriangle,
  X,
} from 'lucide-react';
import type { ParsedDoc } from '../model';
import {
  buildPaperViews,
  collectNumbers,
  searchPaper,
  type ClaimItem,
  type PaperBrief,
  type PaperViews,
  type SearchHit,
  type SkimSection,
} from '../lib/paper-view';
import { briefIsEmpty } from '../lib/paper-skim';
import { glanceIsEmpty, synthesisMarkdown, type GlanceItem } from '../lib/synthesis';
import { openFigure } from './FigureLightbox';
import { copyText } from '../lib/clipboard';
import { scrollInPane } from '../lib/scroll';
import { FigureThumbImage, NewTabLink, PaperImage } from './Inline';
import { DocTable } from './DocTable';
import { safeFileName, tableToCsv } from '../lib/table-tools';

function jumpToNotes(setId: string, headingId?: string) {
  window.location.hash = `/set/${setId}/notes`;
  if (!headingId) return;
  window.setTimeout(() => {
    const el = document.getElementById(`h-${headingId}`);
    if (el) scrollInPane(el, 'start');
  }, 120);
}

/** Save text as a file on this device. */
export function downloadText(text: string, name: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Scroll a section that is already on this page. Hash URLs are the router. */
function scrollToId(id: string) {
  const node = document.getElementById(id);
  if (node) scrollInPane(node, 'start');
}

function Passage({
  text,
  onLocate,
  className,
  children,
}: {
  text: string;
  onLocate?: (quote: string) => void;
  className?: string;
  children: ReactNode;
}) {
  if (!onLocate) return <span className={className}>{children}</span>;
  return (
    <button type="button" className={`cite-jump ${className ?? ''}`} onClick={() => onLocate(text)} title="Show this in the paper">
      {children}
    </button>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [note, setNote] = useState<'copied' | 'failed' | null>(null);
  return (
    <button
      type="button"
      className={`btn btn-sm ${note === 'copied' ? 'btn-success' : 'btn-ghost'}`}
      onClick={async () => {
        const ok = await copyText(text);
        setNote(ok ? 'copied' : 'failed');
        window.setTimeout(() => setNote(null), 2200);
      }}
    >
      {note === 'copied' ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}{' '}
      {note === 'copied' ? 'Copied' : note === 'failed' ? 'Could not copy' : label}
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Data — tables, equations, figures, supplements, availability
 * ------------------------------------------------------------------ */

export function DataView({
  doc,
  pmcid,
  setId,
  onLocate,
}: {
  doc: ParsedDoc;
  pmcid?: string;
  setId: string;
  onLocate?: (quote: string) => void;
}) {
  const views = useMemo(() => buildPaperViews(doc, pmcid), [doc, pmcid]);
  const { tables, equations, figures, supplements, availability } = views;
  const empty =
    tables.length === 0 && equations.length === 0 && figures.length === 0 && supplements.length === 0 && availability.length === 0;

  if (empty) {
    return (
      <div className="mode-empty">
        <p>This paper has no machine-readable tables, equations, figures, or supplementary files.</p>
      </div>
    );
  }

  return (
    <div className="paper-pane fade-in">
      <nav className="pane-jump" aria-label="Jump to">
        {supplements.length > 0 && (
          <button type="button" onClick={() => scrollToId('d-supp')}>{supplements.length} supplementary</button>
        )}
        {tables.length > 0 && (
          <button type="button" onClick={() => scrollToId('d-tables')}>{tables.length} tables</button>
        )}
        {figures.length > 0 && (
          <button type="button" onClick={() => scrollToId('d-figures')}>{figures.length} figures</button>
        )}
        {equations.length > 0 && (
          <button type="button" onClick={() => scrollToId('d-equations')}>{equations.length} equations</button>
        )}
        {availability.length > 0 && (
          <button type="button" onClick={() => scrollToId('d-availability')}>availability</button>
        )}
      </nav>

      {supplements.length > 0 && (
        <section id="d-supp" className="pane-section">
          <h2 className="pane-title">
            <FileSpreadsheet size={18} aria-hidden /> Supplementary files
          </h2>
          <div className="supp-grid">
            {supplements.map((item, i) => (
              <div key={i} className="supp-card">
                <div className="supp-head">
                  <span className="supp-name">{item.name}</span>
                  {item.href ? (
                    <NewTabLink className="btn btn-sm" href={item.href}>
                      Open <ExternalLink size={13} aria-hidden />
                    </NewTabLink>
                  ) : (
                    item.file && <span className="meta-chip">{item.file}</span>
                  )}
                </div>
                {item.description && <p className="supp-desc">{item.description}</p>}
                {item.href && item.file && <span className="supp-file">{item.file}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {tables.length > 0 && (
        <section id="d-tables" className="pane-section">
          <h2 className="pane-title">
            <Table2 size={18} aria-hidden /> Tables
          </h2>
          {tables.map((table, i) => (
            <figure key={i} className="data-figure">
              <figcaption>
                <Passage text={table.caption || table.label} onLocate={onLocate}>
                  <strong>{table.label}</strong>
                  {table.caption ? ` ${table.caption}` : ''}
                  <span className="data-section">{table.section}</span>
                </Passage>
              </figcaption>
              {table.block ? (
                <DocTable block={table.block} />
              ) : (
                <p className="figure-fallback-block">
                  {table.note || 'This table is not in the machine-readable full text.'}
                  {table.link ? (
                    <>
                      {' '}
                      <NewTabLink href={table.link}>
                        Read it in the article <ExternalLink size={12} aria-hidden />
                      </NewTabLink>
                    </>
                  ) : null}
                </p>
              )}
              <div className="data-actions">
                {table.block ? (
                  <>
                    <CopyButton
                      label="Copy as TSV"
                      text={[table.block.header, ...table.block.rows].map((row) => row.join('\t')).join('\n')}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => table.block && downloadText(tableToCsv(table.block.header, table.block.rows), `${safeFileName(table.label)}.csv`, 'text/csv')}
                    >
                      <Download size={14} aria-hidden /> CSV
                    </button>
                  </>
                ) : null}
                {onLocate ? null : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => jumpToNotes(setId)}>
                    In context <ArrowUpRight size={13} aria-hidden />
                  </button>
                )}
              </div>
            </figure>
          ))}
        </section>
      )}

      {figures.length > 0 && (
        <section id="d-figures" className="pane-section">
          <h2 className="pane-title">
            <Image size={18} aria-hidden /> Figures
          </h2>
          <div className="figure-grid">
            {figures.map((figure, i) => (
              <div key={i} className="figure-card">
                <div className="figure-label">{figure.label}</div>
                {figure.image ? <PaperImage src={figure.image} alt={figure.label} caption={`${figure.label}. ${figure.caption}`.trim()} /> : null}
                <p className="figure-caption">
                  <Passage text={figure.caption || figure.label} onLocate={onLocate}>
                    {figure.caption || 'No caption was published with this figure.'}
                  </Passage>
                </p>
                <div className="figure-card-foot">
                  <span className="data-section">{figure.section}</span>
                  {!figure.image && (figure.link || pmcid) ? (
                    <NewTabLink href={figure.link ?? `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmcid}/`}>
                      View <ExternalLink size={12} aria-hidden />
                    </NewTabLink>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          {pmcid && figures.every((figure) => !figure.image) && (
            <p className="pane-note">
              This article's artwork is not published with its machine-readable text.{' '}
              <NewTabLink href={`https://www.ncbi.nlm.nih.gov/pmc/articles/${pmcid}/`}>
                View the figures in the article <ExternalLink size={12} aria-hidden />
              </NewTabLink>
            </p>
          )}
        </section>
      )}

      {equations.length > 0 && (
        <section id="d-equations" className="pane-section">
          <h2 className="pane-title">
            <Sigma size={18} aria-hidden /> Equations
          </h2>
          {equations.map((equation, i) => (
            <figure key={i} className="data-figure">
              <figcaption>
                <strong>{equation.label}</strong>
                <span className="data-section">{equation.section}</span>
              </figcaption>
              <pre className="equation-block">
                <code>{equation.code}</code>
              </pre>
              <div className="data-actions">
                <CopyButton text={equation.code} />
              </div>
            </figure>
          ))}
        </section>
      )}

      {availability.length > 0 && (
        <section id="d-availability" className="pane-section">
          <h2 className="pane-title">
            <Database size={18} aria-hidden /> Data availability
          </h2>
          {availability.map((item, i) => (
            <div key={i} className="availability-card">
              <div className="availability-title">{item.title}</div>
              <p>{item.text}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Claims — what the paper says it found
 * ------------------------------------------------------------------ */

const CLAIM_FILTERS: Array<{ key: 'all' | ClaimItem['kind']; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'finding', label: 'Findings' },
  { key: 'conclusion', label: 'Conclusions' },
  { key: 'quantified', label: 'Quantified' },
];

function highlight(text: string, ranges: Array<[number, number]>) {
  if (ranges.length === 0) return text;
  const parts: Array<string | JSX.Element> = [];
  let last = 0;
  ranges.forEach(([start, end], i) => {
    if (start > last) parts.push(text.slice(last, start));
    parts.push(
      <mark key={i} className="hit-mark">
        {text.slice(start, end)}
      </mark>,
    );
    last = end;
  });
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function ClaimsView({
  doc,
  pmcid,
  setId,
  onLocate,
}: {
  doc: ParsedDoc;
  pmcid?: string;
  setId: string;
  onLocate?: (quote: string) => void;
}) {
  const views = useMemo(() => buildPaperViews(doc, pmcid), [doc, pmcid]);
  const [filter, setFilter] = useState<'all' | ClaimItem['kind']>('all');
  const claims = views.claims.filter((claim) => filter === 'all' || claim.kind === filter);

  if (views.claims.length === 0) {
    return (
      <div className="mode-empty">
        <p>
          No explicit claims were found. This paper may be a review or a resource description rather than a study
          reporting findings — the Skim tab is the faster way through it.
        </p>
      </div>
    );
  }

  return (
    <div className="paper-pane fade-in">
      <div className="mode-toolbar">
        <div className="toolbar-group" role="group" aria-label="Claim type">
          {CLAIM_FILTERS.map((option) => {
            const count =
              option.key === 'all' ? views.claims.length : views.claims.filter((c) => c.kind === option.key).length;
            if (count === 0 && option.key !== 'all') return null;
            return (
              <button
                key={option.key}
                type="button"
                className={`chip ${filter === option.key ? 'chip-active' : ''}`}
                aria-pressed={filter === option.key}
                onClick={() => setFilter(option.key)}
              >
                {option.label} ({count})
              </button>
            );
          })}
        </div>
        <CopyButton label="Copy all" text={claims.map((c) => `• ${c.text}`).join('\n')} />
      </div>

      <ol className="claim-list">
        {claims.map((claim, i) => {
          const at = claim.text.toLowerCase().indexOf(claim.trigger.toLowerCase());
          const ranges: Array<[number, number]> = at >= 0 ? [[at, at + claim.trigger.length]] : [];
          return (
            <li key={i} className={`claim-card claim-${claim.kind}`}>
              <p className="claim-text">
                <Passage text={claim.text} onLocate={onLocate}>
                  {highlight(claim.text, ranges)}
                </Passage>
              </p>
              <div className="claim-foot">
                <span className={`claim-kind claim-kind-${claim.kind}`}>{claim.kind}</span>
                {onLocate ? (
                  <span className="claim-section">{claim.section}</span>
                ) : (
                  <button type="button" className="claim-section" onClick={() => jumpToNotes(setId)}>
                    {claim.section} <ArrowUpRight size={12} aria-hidden />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Find — search text and numbers
 * ------------------------------------------------------------------ */

export function FindView({
  doc,
  setId,
  onLocate,
}: {
  doc: ParsedDoc;
  setId: string;
  onLocate?: (quote: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'text' | 'numbers'>('text');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.matchMedia('(min-width: 900px)').matches) inputRef.current?.focus();
  }, []);

  const hits: SearchHit[] = useMemo(() => (mode === 'text' ? searchPaper(doc, query) : []), [doc, query, mode]);
  const numbers = useMemo(() => (mode === 'numbers' ? collectNumbers(doc) : []), [doc, mode]);
  const filteredNumbers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return numbers;
    return numbers.filter((n) => n.value.toLowerCase().includes(needle) || n.text.toLowerCase().includes(needle));
  }, [numbers, query]);

  const total = mode === 'text' ? hits.reduce((sum, hit) => sum + hit.ranges.length, 0) : filteredNumbers.length;

  return (
    <div className="paper-pane fade-in">
      <div className="find-bar">
        <div className="review-search-field">
          <Search size={17} aria-hidden />
          <input
            ref={inputRef}
            className="input review-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={mode === 'text' ? 'Find any word, phrase, or value…' : 'Filter the numbers…'}
            aria-label="Search this paper"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="find-clear" onClick={() => setQuery('')} aria-label="Clear search">
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
        <div className="toolbar-group" role="group" aria-label="Search mode">
          <button
            type="button"
            className={`chip ${mode === 'text' ? 'chip-active' : ''}`}
            aria-pressed={mode === 'text'}
            onClick={() => setMode('text')}
          >
            Text
          </button>
          <button
            type="button"
            className={`chip ${mode === 'numbers' ? 'chip-active' : ''}`}
            aria-pressed={mode === 'numbers'}
            onClick={() => setMode('numbers')}
          >
            <Hash size={13} aria-hidden /> Numbers
          </button>
        </div>
      </div>

      <p className="find-count">
        {mode === 'text' && query.trim().length < 2
          ? 'Type at least two characters.'
          : `${total} ${mode === 'text' ? (total === 1 ? 'match' : 'matches') : total === 1 ? 'value' : 'values'}${
              mode === 'text' ? ` in ${hits.length} ${hits.length === 1 ? 'block' : 'blocks'}` : ''
            }`}
      </p>

      {mode === 'text' ? (
        <ol className="hit-list">
          {hits.map((hit, i) => (
            <li key={i} className="hit-card">
              <div className="hit-section">{hit.section}</div>
              <p className="hit-text">
                <Passage text={hit.text} onLocate={onLocate}>
                  {highlight(hit.text, hit.ranges)}
                </Passage>
              </p>
              {onLocate ? null : (
                <button type="button" className="claim-section" onClick={() => jumpToNotes(setId)}>
                  Open in Notes <ArrowUpRight size={12} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <ol className="hit-list">
          {filteredNumbers.map((item, i) => (
            <li key={i} className="hit-card">
              <div className="number-row">
                <span className="number-value">{item.value}</span>
                <span className="hit-section">{item.section}</span>
              </div>
              <p className="hit-text">
                <Passage text={item.text} onLocate={onLocate}>
                  {item.text}
                </Passage>
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Skim — read the paper fast
 * ------------------------------------------------------------------ */

const ROLE_LABEL: Record<SkimSection['role'], string> = {
  abstract: 'Abstract',
  intro: 'Intro',
  methods: 'Methods',
  results: 'Results',
  discussion: 'Discussion',
  conclusion: 'Conclusion',
  other: '',
  apparatus: '',
};

function briefText(brief: PaperBrief): string {
  return [
    brief.verdict,
    brief.asked && `Asked: ${brief.asked}`,
    brief.did && `Did: ${brief.did}`,
    brief.found && `Found: ${brief.found}`,
    brief.caveat && `Watch for: ${brief.caveat}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function SkimSectionCard({
  section,
  onOpen,
  onLocate,
}: {
  section: SkimSection;
  onOpen?: (id: string) => void;
  onLocate?: (quote: string) => void;
}) {
  const role = ROLE_LABEL[section.role];
  const inner = (
    <>
      <div className="skim-head">
        <span className="skim-title" data-depth={section.depth}>
          {section.title}
        </span>
        <span className="skim-head-meta">
          {role && <span className={`skim-role skim-role-${section.role}`}>{role}</span>}
          <span className="skim-words">{section.words} words</span>
        </span>
      </div>
      {section.gist && (
        <p className="skim-gist">
          <Passage text={section.gist} onLocate={onLocate}>
            {section.gist}
          </Passage>
        </p>
      )}
      {section.bullets.length > 0 && (
        <ul className="skim-bullets">
          {section.bullets.map((bullet, i) => (
            <li key={i}>
              <Passage text={bullet} onLocate={onLocate}>
                {bullet}
              </Passage>
            </li>
          ))}
        </ul>
      )}
      {section.numbers.length > 0 && (
        <div className="skim-numbers">
          {section.numbers.map((value, j) => (
            <span key={j} className="number-chip">
              {value}
            </span>
          ))}
        </div>
      )}
    </>
  );

  if (onLocate || !onOpen) {
    return (
      <div className="skim-card" id={`skim-${section.id}`}>
        {inner}
      </div>
    );
  }

  return (
    <button
      type="button"
      className="skim-card"
      id={`skim-${section.id}`}
      onClick={() => onOpen(section.id)}
    >
      {inner}
    </button>
  );
}

const GLANCE_ROWS: Array<{ key: keyof PaperViews['glance']; label: string }> = [
  { key: 'design', label: 'Design' },
  { key: 'samples', label: 'Sample' },
  { key: 'organisms', label: 'Organisms' },
  { key: 'methods', label: 'Methods' },
  { key: 'stats', label: 'Statistics' },
];

function GlanceChip({ item, onLocate }: { item: GlanceItem; onLocate?: (quote: string) => void }) {
  const label = (
    <>
      {item.label}
      {item.count > 1 && <span className="glance-count">×{item.count}</span>}
    </>
  );
  if (!onLocate) {
    return (
      <span className="glance-chip" title={item.evidence}>
        {label}
      </span>
    );
  }
  return (
    <button type="button" className="glance-chip" title={`${item.evidence}\n\nShow this in the paper`} onClick={() => onLocate(item.evidence)}>
      {label}
    </button>
  );
}

/** Shared skim report: import preview and the Skim tab. */
export function SkimReport({
  views,
  onOpenSection,
  onLocate,
  title,
  citation,
  link,
}: {
  views: PaperViews;
  onOpenSection?: (headingId: string) => void;
  onLocate?: (quote: string) => void;
  title?: string;
  citation?: string;
  link?: string;
}) {
  const sections = views.skim.filter((section) => section.gist || section.numbers.length > 0);
  const { brief } = views;
  const topClaims = views.claims.filter((claim) => claim.kind === 'finding' || claim.kind === 'conclusion').slice(0, 4);

  const glance = views.glance;
  const keyFigures = views.figures.filter((figure) => figure.image).slice(0, 8);
  const keyNumbers = sections
    .flatMap((section) => section.numbers.map((value) => ({ value, text: `${section.title}: ${section.gist}` })))
    .slice(0, 12);

  const saveSynthesis = () => {
    const markdown = synthesisMarkdown({
      title: title || 'Paper synthesis',
      citation,
      link,
      brief,
      glance,
      claims: topClaims.map((claim) => claim.text),
      numbers: keyNumbers,
      sections,
      figures: views.figures.map((figure) => ({ label: figure.label, caption: figure.caption, image: figure.image })),
    });
    downloadText(markdown, `${safeFileName(title || 'paper')} synthesis.md`, 'text/markdown');
  };

  if (sections.length === 0 && briefIsEmpty(brief) && glanceIsEmpty(glance)) {
    return (
      <div className="mode-empty">
        <p>This paper is too short to skim — read it on the Notes tab.</p>
      </div>
    );
  }

  return (
    <div className="skim-report">
      <div className="skim-toolbar">
        <button type="button" className="btn btn-sm btn-ghost" onClick={saveSynthesis} title="Save the brief, study design, claims, figures, and section summaries as one Markdown file">
          <FileDown size={14} aria-hidden /> Download synthesis
        </button>
      </div>
      {!briefIsEmpty(brief) && (
        <section className="pane-section skim-brief">
          <div className="skim-brief-head">
            <h2 className="pane-title">
              <Quote size={18} aria-hidden /> The paper in one pass
            </h2>
            <CopyButton label="Copy brief" text={briefText(brief)} />
          </div>
          {brief.verdict && <p className="skim-verdict">{brief.verdict}</p>}
          <div className="skim-slots">
            {brief.asked && (
              <div className="skim-slot">
                <div className="skim-slot-label">
                  <Target size={14} aria-hidden /> Asked
                </div>
                <p>
                  <Passage text={brief.asked} onLocate={onLocate}>
                    {brief.asked}
                  </Passage>
                </p>
              </div>
            )}
            {brief.did && (
              <div className="skim-slot">
                <div className="skim-slot-label">
                  <FlaskConical size={14} aria-hidden /> Did
                </div>
                <p>
                  <Passage text={brief.did} onLocate={onLocate}>
                    {brief.did}
                  </Passage>
                </p>
              </div>
            )}
            {brief.found && (
              <div className="skim-slot">
                <div className="skim-slot-label">
                  <CircleCheck size={14} aria-hidden /> Found
                </div>
                <p>
                  <Passage text={brief.found} onLocate={onLocate}>
                    {brief.found}
                  </Passage>
                </p>
              </div>
            )}
            {brief.caveat && (
              <div className="skim-slot">
                <div className="skim-slot-label">
                  <AlertTriangle size={14} aria-hidden /> Watch for
                </div>
                <p>
                  <Passage text={brief.caveat} onLocate={onLocate}>
                    {brief.caveat}
                  </Passage>
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {!glanceIsEmpty(glance) && (
        <section className="pane-section skim-glance">
          <h2 className="pane-title">
            <Microscope size={18} aria-hidden /> Study at a glance
          </h2>
          <dl className="glance-grid">
            {GLANCE_ROWS.filter((row) => glance[row.key].length > 0).map((row) => (
              <div key={row.key} className="glance-row">
                <dt>{row.label}</dt>
                <dd>
                  {glance[row.key].map((item) => (
                    <GlanceChip key={item.label} item={item} onLocate={onLocate} />
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          <p className="pane-note">Read from the paper's own words. {onLocate ? 'Tap a label to see the sentence it came from.' : 'Hover a label to see the sentence it came from.'}</p>
        </section>
      )}

      {keyFigures.length > 0 && (
        <section className="pane-section">
          <h2 className="pane-title">
            <Image size={18} aria-hidden /> Figures
          </h2>
          <div className="figure-strip">
            {keyFigures.map((figure) => (
              <button
                key={figure.image}
                type="button"
                className="figure-thumb"
                onClick={(event) => openFigure(
                  event.currentTarget.querySelector('img')?.getAttribute('src') ?? figure.image!,
                  `${figure.label}. ${figure.caption}`.trim(),
                )}
                title={figure.caption || figure.label}
              >
                <FigureThumbImage src={figure.image!} alt={figure.label} caption={`${figure.label}. ${figure.caption}`.trim()} />
                <span>{figure.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {topClaims.length > 0 && (
        <section className="pane-section">
          <h2 className="pane-title">Headline claims</h2>
          <ul className="skim-claims">
            {topClaims.map((claim, i) => (
              <li key={i}>
                <Passage text={claim.text} onLocate={onLocate}>
                  {claim.text}
                </Passage>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sections.length > 0 && (
        <section className="pane-section">
          <h2 className="pane-title">Section by section</h2>
          {sections.length > 3 && (
            <nav className="skim-toc" aria-label="Sections">
              {sections.map((section) => (
                <button
                  key={section.id || section.title}
                  type="button"
                  onClick={() => scrollToId(`skim-${section.id}`)}
                >
                  {section.title}
                </button>
              ))}
            </nav>
          )}
          <div className="skim-list">
            {sections.map((section, i) => (
              <SkimSectionCard
                key={section.id || `${section.title}-${i}`}
                section={section}
                onOpen={onLocate ? undefined : onOpenSection}
                onLocate={onLocate}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function LiveSkimList({ sections }: { sections: SkimSection[] }) {
  const visible = sections.filter((section) => section.gist || section.numbers.length > 0);
  if (visible.length === 0) return null;
  return (
    <ol className="skim-live">
      {visible.map((section, i) => (
        <li key={section.id || `${section.title}-${i}`}>
          <strong>{section.title}</strong>
          {section.gist && <p>{section.gist}</p>}
        </li>
      ))}
    </ol>
  );
}

export function SkimView({
  doc,
  pmcid,
  setId,
  onLocate,
}: {
  doc: ParsedDoc;
  pmcid?: string;
  setId: string;
  onLocate?: (quote: string) => void;
}) {
  const views = useMemo(() => buildPaperViews(doc, pmcid), [doc, pmcid]);
  const meta = doc.meta ?? {};
  const citation = [meta.authors, meta.journal, meta.year && `(${meta.year})`].filter(Boolean).join('. ');
  const link = meta.doi ? `https://doi.org/${meta.doi}` : pmcid ? `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/` : undefined;
  return (
    <div className="paper-pane fade-in">
      <SkimReport
        views={views}
        title={meta.title || doc.title}
        citation={citation || undefined}
        link={link}
        onLocate={onLocate}
        onOpenSection={onLocate ? undefined : (headingId) => jumpToNotes(setId, headingId)}
      />
    </div>
  );
}
