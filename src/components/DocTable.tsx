import { useMemo } from 'react';
import type { TableBlock } from '../model';
import { tableDisplayRows } from '../lib/table-tools';
import { autoLink } from './Inline';

/** One table renderer for the article, Notes, and Data views. */
export function DocTable({
  block,
  id,
  className,
}: {
  block: Pick<TableBlock, 'header' | 'rows'>;
  id?: string;
  className?: string;
}) {
  const rows = useMemo(() => tableDisplayRows(block.header, block.rows), [block]);
  const width = Math.max(1, block.header.length);
  return (
    <div id={id} className={`table-scroll ${className ?? ''}`} tabIndex={0} aria-label="Table">
      <table className="doc-table">
        <thead>
          <tr>
            {block.header.map((cell, i) => (
              <th key={i} scope="col">{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) =>
            row.kind === 'group' ? (
              <tr key={i} className="doc-table-group">
                <th colSpan={width} scope="colgroup">{row.text}</th>
              </tr>
            ) : (
              <tr key={i}>
                {row.cells.map((cell, j) => (
                  <td key={j}>{autoLink(cell, `c${i}-${j}`)}</td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
