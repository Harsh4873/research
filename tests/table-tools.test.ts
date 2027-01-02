import { describe, expect, it } from 'vitest';
import { safeFileName, tableDisplayRows, tableToCsv } from '../src/lib/table-tools';

const header = ['Division', 'Description', 'Release 191', 'Increase'];
const rows = [
  ['Taxonomic divisions', 'Taxonomic divisions', 'Taxonomic divisions', 'Taxonomic divisions'],
  ['SYN', 'Synthetic', '928 200 038', '494.2%'],
  ['', '', '', ''],
  ['TOTAL', 'All GenBank sequences', '451 278 177 138', '33.1%'],
];

describe('tableDisplayRows', () => {
  it('shows a spanned group label once and drops blank rows', () => {
    expect(tableDisplayRows(header, rows)).toEqual([
      { kind: 'group', text: 'Taxonomic divisions' },
      { kind: 'row', cells: ['SYN', 'Synthetic', '928 200 038', '494.2%'] },
      { kind: 'row', cells: ['TOTAL', 'All GenBank sequences', '451 278 177 138', '33.1%'] },
    ]);
  });

  it('treats a lone first-column label in a wide table as a group', () => {
    expect(tableDisplayRows(['A', 'B', 'C'], [['Controls', '', '']])).toEqual([{ kind: 'group', text: 'Controls' }]);
  });

  it('keeps ordinary rows that repeat a value', () => {
    expect(tableDisplayRows(['A', 'B'], [['1', '1']])).toEqual([{ kind: 'row', cells: ['1', '1'] }]);
    expect(tableDisplayRows(['A', 'B', 'C'], [['Yes', 'Yes', 'Yes']])).toEqual([{ kind: 'group', text: 'Yes' }]);
    expect(tableDisplayRows(['A', 'B', 'C'], [['12', '12', '12']])).toEqual([{ kind: 'row', cells: ['12', '12', '12'] }]);
  });
});

describe('tableToCsv', () => {
  it('quotes cells that need it', () => {
    expect(tableToCsv(['Name', 'Note'], [['a, b', 'say "hi"']])).toBe('Name,Note\r\n"a, b","say ""hi"""\r\n');
  });

  it('writes group bands as a labelled row', () => {
    expect(tableToCsv(header, rows).split('\r\n')[1]).toBe('Taxonomic divisions,,,');
  });

  it('pads short rows to match header width', () => {
    expect(tableToCsv(['A', 'B', 'C'], [['1', '2']])).toBe('A,B,C\r\n1,2,\r\n');
  });
});

describe('safeFileName', () => {
  it('keeps names short and plain', () => {
    expect(safeFileName('Table 1. Growth (bp)')).toBe('Table-1.-Growth-bp');
    expect(safeFileName('///')).toBe('table');
  });
});
