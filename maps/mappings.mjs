import { integer } from '../origin/text.mjs';
import { decodeFields, encodeDelta } from './vlq.mjs';

function nextIndex(previous, change, limit, label) {
  const value = integer(previous + change, label);
  if (value >= limit) {
    throw new RangeError(label + ' exceeds map table');
  }
  return value;
}

export function readMappings(encoded, sourceCount, nameCount) {
  if (typeof encoded !== 'string') {
    throw new TypeError('map mappings must be a string');
  }
  const rows = [];
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;
  for (const row of encoded.split(';')) {
    const segments = [];
    rows.push(segments);
    if (row.length === 0) {
      continue;
    }
    let column = 0;
    for (const item of row.split(',')) {
      const fields = decodeFields(item);
      const previous = column;
      column = integer(column + fields[0], 'generated column');
      if (segments.length && column <= previous) {
        throw new Error('generated columns must increase on each row');
      }
      if (fields.length === 1) {
        segments.push({ column, source: null });
        continue;
      }
      source = nextIndex(source, fields[1], sourceCount, 'source index');
      originalLine = integer(originalLine + fields[2], 'original line');
      originalColumn = integer(originalColumn + fields[3], 'original column');
      const segment = {
        column,
        source,
        originalLine,
        originalColumn,
        name: null,
      };
      if (fields.length === 5) {
        name = nextIndex(name, fields[4], nameCount, 'name index');
        segment.name = name;
      }
      segments.push(segment);
    }
  }
  return rows;
}

export function writeMappings(rows) {
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;
  return rows.map(row => {
    let column = 0;
    return row.map((segment, index) => {
      integer(segment.column, 'generated column');
      if (index > 0 && segment.column <= column) {
        throw new Error('mapping write order is ambiguous');
      }
      const fields = [segment.column - column];
      column = segment.column;
      if (segment.source !== null) {
        fields.push(
          integer(segment.source, 'source index') - source,
          integer(segment.originalLine, 'original line') - originalLine,
          integer(segment.originalColumn, 'original column') - originalColumn,
        );
        source = segment.source;
        originalLine = segment.originalLine;
        originalColumn = segment.originalColumn;
        if (segment.name !== null && segment.name !== undefined) {
          fields.push(integer(segment.name, 'name index') - name);
          name = segment.name;
        }
      }
      return fields.map(encodeDelta).join('');
    }).join(',');
  }).join(';');
}

export function precedingSegment(row, column) {
  let low = 0;
  let high = row.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (row[middle].column <= column) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low - 1;
}
