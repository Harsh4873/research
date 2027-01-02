/**
 * Presentation helpers for paper tables.
 *
 * The JATS converter expands every span onto the grid (so no value shifts into
 * the wrong column). A full-width group label — "Taxonomic divisions" over the
 * rows below it — therefore arrives repeated in every cell. On screen it should
 * read once, as a band across the table.
 */

export type DisplayRow =
  | { kind: 'group'; text: string }
  | { kind: 'row'; cells: string[] };

export function tableDisplayRows(header: readonly string[], rows: readonly (readonly string[])[]): DisplayRow[] {
  const width = Math.max(header.length, ...rows.map((row) => row.length), 0);
  const out: DisplayRow[] = [];
  for (const row of rows) {
    const cells = row.map((cell) => cell.trim());
    if (cells.every((cell) => !cell)) continue;
    const filled = cells.filter(Boolean);
    // A label, not a value: three columns or more and real words ("Yes Yes" in a 2-column table is data).
    const spansAll = width >= 3 && cells.length >= width && filled.length === cells.length && new Set(filled).size === 1 &&
      /[A-Za-z]{3}/.test(filled[0]);
    const loneLabel = width >= 3 && filled.length === 1 && cells[0] && !/\d/.test(cells[0]);
    if (spansAll || loneLabel) {
      out.push({ kind: 'group', text: filled[0] });
      continue;
    }
    out.push({ kind: 'row', cells: [...row] });
  }
  return out;
}

function csvCell(value: string): string {
  const text = value.replace(/\r?\n/g, ' ');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** RFC 4180 CSV. Group bands become a row with the label in the first column. */
export function tableToCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const width = header.length;
  const lines = [header.map(csvCell).join(',')];
  for (const row of tableDisplayRows(header, rows)) {
    if (row.kind === 'group') {
      lines.push([csvCell(row.text), ...Array(Math.max(0, width - 1)).fill('')].join(','));
    } else {
      const padded = [...row.cells];
      while (padded.length < width) padded.push('');
      lines.push(padded.map(csvCell).join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

/** A file name a download can use. */
export function safeFileName(text: string, fallback = 'table'): string {
  const name = text.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return name || fallback;
}
