import type { StudySet } from '../model';
import { hashId } from './extract';
import { parseMarkdown } from './markdown';

export const PAPER_PREFIX = 'paper-';

/**
 * Review papers are ordinary study sets marked by an id prefix, so they sync,
 * export, and study exactly like note sets with no schema change.
 */
export function isPaperSet(setId: string): boolean {
  return setId.startsWith(PAPER_PREFIX);
}

export function createPaperSet(title: string, markdown: string, now: number): StudySet {
  const id = `${PAPER_PREFIX}${now.toString(36)}-${hashId(markdown).slice(0, 6)}`;
  return { id, title: title.trim() || 'Untitled paper', markdown, createdAt: now, updatedAt: now };
}

/**
 * A stable identity for a fetched paper. Reference lists cite the same work by
 * PMID, DOI, and PMCID at once, so bulk imports must collapse them.
 */
export function paperIdentity(meta: { pmid?: string; pmcid?: string; doi?: string; title?: string }): string {
  if (meta.pmid) return `pmid:${meta.pmid}`;
  if (meta.pmcid) return `pmcid:${meta.pmcid.toUpperCase()}`;
  if (meta.doi) return `doi:${meta.doi.toLowerCase()}`;
  return `title:${(meta.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`;
}

/** Every normalized identifier key a paper carries, for reliable duplicate detection. */
export function paperIdentities(meta: { pmid?: string; pmcid?: string; doi?: string; title?: string }): string[] {
  const keys: string[] = [];
  if (meta.pmid) keys.push(`pmid:${meta.pmid.trim()}`);
  if (meta.pmcid) keys.push(`pmcid:${meta.pmcid.trim().toUpperCase()}`);
  if (meta.doi) keys.push(`doi:${meta.doi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').toLowerCase()}`);
  if (keys.length === 0) {
    keys.push(`title:${(meta.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`);
  }
  return keys;
}

/** Keep the first copy of each distinct paper, preferring richer full text. */
export function dedupePapers<T extends { meta: { pmid?: string; pmcid?: string; doi?: string; title?: string }; fullText?: boolean }>(
  items: T[],
): T[] {
  const byIdentity = new Map<string, T>();
  for (const item of items) {
    const key = paperIdentity(item.meta);
    const existing = byIdentity.get(key);
    if (!existing || (item.fullText === true && existing.fullText !== true)) byIdentity.set(key, item);
  }
  return [...byIdentity.values()];
}

export interface PaperFrontMatter {
  title?: string;
  authors?: string;
  journal?: string;
  year?: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  source?: string;
  textlayer?: string;
  pdfurl?: string;
  license?: string;
  keywords?: string;
  tags?: string;
}

/** Parse comma-separated tags from front matter. */
export function parsePaperTags(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const tag = part.replace(/\s+/g, ' ').trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

/** Read a paper's saved tags directly from its Markdown. */
export function paperTags(markdown: string): string[] {
  return parsePaperTags(paperFrontMatter(markdown).tags);
}

function escapeTagLine(tags: readonly string[]): string {
  const clean = tags
    .map((tag) => tag.replace(/[\r\n,]+/g, ' ').replace(/\s+/g, ' ').replace(/"/g, "'").trim())
    .filter(Boolean)
    .join(', ');
  if (!clean) return '';
  return /[:#\-[\]{}&*!|>%@`]/.test(clean) ? `"${clean}"` : clean;
}

/** Write or remove the `tags:` field inside YAML front matter without disturbing other fields. */
export function setPaperTags(markdown: string, nextTags: readonly string[]): string {
  const unique = parsePaperTags(nextTags.map((tag) => tag.replace(/,/g, ' ')).join(','));
  const value = escapeTagLine(unique);
  const normalized = markdown.replace(/\r\n?/g, '\n');
  if (normalized.startsWith('---\n')) {
    const lines = normalized.split('\n');
    let end = -1;
    for (let j = 1; j < lines.length; j += 1) {
      const t = lines[j].trim();
      if (t === '---' || t === '...') {
        end = j;
        break;
      }
    }
    if (end > 0) {
      const body = lines.slice(1, end).filter((line) => !/^tags:\s*/i.test(line));
      if (value) body.push(`tags: ${value}`);
      return ['---', ...body, lines[end], ...lines.slice(end + 1)].join('\n');
    }
  }
  if (!value) return normalized;
  return `---\ntags: ${value}\n---\n\n${normalized}`;
}

/** Read the YAML front matter Review writes at the top of each paper set. */
export function paperFrontMatter(markdown: string): PaperFrontMatter {
  return parseMarkdown(markdown).meta ?? {};
}

/**
 * Heading that separates user annotations from fetched paper content. Notes
 * stay inside the paper markdown so sync, export, and study keep working with
 * no schema change; refresh defines and preserves this section explicitly.
 */
export const ADDED_NOTES_HEADING = '## Added notes';

const ADDED_NOTES_LINE = /^## added notes\s*$/i;

export interface PaperContent {
  /** Fetched paper content with any user notes section removed. */
  content: string;
  /** The preserved user notes section, heading included, or '' when absent. */
  notes: string;
}

/** Split a paper markdown into fetched content and the user notes section. */
export function splitPaperNotes(markdown: string): PaperContent {
  const lines = markdown.split('\n');
  const at = lines.findIndex((line) => ADDED_NOTES_LINE.test(line.trim()));
  if (at < 0) return { content: markdown, notes: '' };
  return {
    content: lines.slice(0, at).join('\n').trimEnd(),
    notes: lines.slice(at).join('\n').trim(),
  };
}

/** Append a user note under the notes heading, adding the heading when absent. */
export function appendPaperNote(markdown: string, note: string): string {
  const { content, notes } = splitPaperNotes(markdown);
  const body = note.trim();
  if (!notes) return `${content.trimEnd()}\n\n${ADDED_NOTES_HEADING}\n\n${body}\n`;
  return `${content.trimEnd()}\n\n${notes}\n\n${body}\n`;
}

/** Each paragraph under the notes heading. */
export function listPaperNotes(markdown: string): string[] {
  const { notes } = splitPaperNotes(markdown);
  if (!notes) return [];
  const lines = notes.split('\n');
  const body = ADDED_NOTES_LINE.test(lines[0]?.trim() ?? '') ? lines.slice(1).join('\n') : notes;
  return body.split(/\n{2,}/).map((note) => note.trim()).filter(Boolean);
}

/** Replace one note by index, keeping the other notes and paper text intact. */
export function updatePaperNote(markdown: string, index: number, nextNote: string): string {
  const { content } = splitPaperNotes(markdown);
  const trimmed = nextNote.trim();
  const list = listPaperNotes(markdown);
  if (index < 0 || index >= list.length || !trimmed) return markdown;
  const updated = list.map((note, position) => (position === index ? trimmed : note));
  return `${content.trimEnd()}\n\n${ADDED_NOTES_HEADING}\n\n${updated.join('\n\n')}\n`;
}

/** Extract the quoted passage from a saved quote note like `> "..."` or `> "..." (p. 4)`. */
export function extractNoteQuote(note: string): string | null {
  const firstLine = note.trim().split('\n')[0]?.trim() ?? '';
  if (!firstLine.startsWith('>')) return null;
  const text = firstLine
    .replace(/^>\s*/, '')
    .replace(/\s*\(p\.\s*\d+\)\s*$/i, '')
    .replace(/^[“"]|[”"]$/g, '')
    .trim();
  return text.length >= 6 ? text : null;
}

export function removePaperNote(markdown: string, index: number): string {
  const { content } = splitPaperNotes(markdown);
  const kept = listPaperNotes(markdown).filter((_, position) => position !== index);
  if (kept.length === 0) return `${content.trimEnd()}\n`;
  return `${content.trimEnd()}\n\n${ADDED_NOTES_HEADING}\n\n${kept.join('\n\n')}\n`;
}

/**
 * Merge a fresh fetch with the user's current notes and tags. The fetched content wins;
 * the notes section and user tags from the current copy are preserved verbatim.
 */
export function applyPaperRefresh(currentMarkdown: string, fetchedMarkdown: string): string {
  const { notes } = splitPaperNotes(currentMarkdown);
  const currentTags = paperTags(currentMarkdown);
  const { content } = splitPaperNotes(fetchedMarkdown);
  const withTags = currentTags.length > 0 ? setPaperTags(content, currentTags) : fetchedMarkdown;
  if (!notes) return currentTags.length > 0 ? withTags : fetchedMarkdown;
  const refreshedContent = splitPaperNotes(withTags).content;
  return `${refreshedContent.trimEnd()}\n\n${notes}\n`;
}

/** "Journal of Bacteriology, 2024" for cards and headers. */
export function paperSubtitle(meta: PaperFrontMatter): string {
  return [meta.journal, meta.year].filter(Boolean).join(', ');
}

/** Titles keep Markdown italics for species names. This drops the marks for tabs, buttons and file names. */
export function plainTitle(title: string): string {
  return title.replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, '$1').replace(/\s+/g, ' ').trim();
}
