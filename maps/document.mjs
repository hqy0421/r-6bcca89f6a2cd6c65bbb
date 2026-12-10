import { distinct, list, localSource } from '../origin/catalog.mjs';
import { TextGrid, point } from '../origin/text.mjs';
import { precedingSegment, readMappings } from './mappings.mjs';

function stringTable(value, label) {
  const table = list(value, label);
  if (!table.every(item => typeof item === 'string')) {
    throw new TypeError(label + ' contains a non-string');
  }
  return table.slice();
}

export class MapDocument {
  constructor(raw, file, bundle, catalog) {
    if (!raw || raw.version !== 3 || raw.file !== file) {
      throw new Error('expected a v3 map for ' + file);
    }
    if (raw.sections || raw.sourceRoot) {
      throw new Error('expected a flat map with workspace-relative names');
    }
    this.file = file;
    this.generated = new TextGrid(bundle, file);
    this.sources = distinct(stringTable(raw.sources, 'sources').map(localSource), 'map source');
    this.names = stringTable(raw.names, 'names');
    this.content = list(raw.sourcesContent, 'sourcesContent');
    if (this.sources.length !== this.content.length) {
      throw new Error('source and content tables differ in length');
    }
    this.sourceChecks = this.sources.map((source, index) => ({
      source,
      verified: catalog.matches(source, this.content[index]),
    }));
    this.rows = readMappings(raw.mappings, this.sources.length, this.names.length);
    if (this.rows.length > this.generated.lines.length) {
      throw new Error('map extends past the bundle');
    }
    this.validateRows(catalog);
  }

  validateRows(catalog) {
    for (const [line, row] of this.rows.entries()) {
      const limit = this.generated.lines[line].length;
      for (const entry of row) {
        if (entry.column > limit) {
          throw new Error('mapping begins outside bundle line ' + (line + 1));
        }
        if (entry.source === null || !this.sourceChecks[entry.source].verified) {
          continue;
        }
        const source = catalog.require(this.sources[entry.source]);
        source.grid.offset(point(entry.originalLine, entry.originalColumn));
      }
    }
  }

  runAt(position) {
    this.generated.offset(position);
    const row = this.rows[position.line] || [];
    const index = precedingSegment(row, position.column);
    const anchor = row[index];
    const end = row[index + 1]?.column ?? this.generated.line(position.line).length;
    if (!anchor || anchor.source === null) {
      return {
        start: anchor?.column ?? 0,
        end,
        reason: 'unmapped',
      };
    }
    const source = this.sourceChecks[anchor.source];
    return {
      start: anchor.column,
      end,
      source: source.source,
      original: point(anchor.originalLine, anchor.originalColumn),
      name: anchor.name == null ? null : this.names[anchor.name],
      reason: source.verified ? null : 'source-content',
    };
  }

  *runs(line, first, limit) {
    this.generated.offset(point(line, first));
    this.generated.offset(point(line, limit));
    let cursor = first;
    while (cursor < limit) {
      const run = this.runAt(point(line, cursor));
      const end = Math.min(run.end, limit);
      if (end <= cursor) {
        throw new Error('map segment did not advance');
      }
      yield { run, start: cursor, end };
      cursor = end;
    }
  }

  describe() {
    let mapped = 0;
    let unmapped = 0;
    for (const row of this.rows) {
      for (const entry of row) {
        if (entry.source === null) {
          unmapped += 1;
        } else {
          mapped += 1;
        }
      }
    }
    return {
      file: this.file,
      lines: this.generated.lines.length,
      mapped,
      unmapped,
      names: this.names.slice(),
      sources: this.sourceChecks.slice(),
    };
  }
}
