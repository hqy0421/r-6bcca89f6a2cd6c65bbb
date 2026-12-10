import { point } from '../origin/text.mjs';
import { writeMappings } from '../maps/mappings.mjs';
import { mappingTokens } from './tokens.mjs';

class StringIndices {
  constructor() {
    this.ids = new Map();
    this.table = [];
  }

  intern(value) {
    if (this.ids.has(value)) {
      return this.ids.get(value);
    }
    const id = this.table.length;
    this.table.push(value);
    this.ids.set(value, id);
    return id;
  }
}

export class BundleWriter {
  constructor(file, catalog) {
    this.file = file;
    this.catalog = catalog;
    this.rows = [[]];
    this.chunks = [];
    this.pieces = [];
    this.names = new StringIndices();
    this.sources = new StringIndices();
    this.line = 0;
    this.column = 0;
    this.offset = 0;
  }

  position() {
    return point(this.line, this.column);
  }

  mark(entry) {
    const row = this.rows[this.line];
    if (row.at(-1)?.column === this.column) {
      throw new Error('two assembly anchors at one column');
    }
    row.push({ column: this.column, ...entry });
  }

  appendText(text) {
    this.chunks.push(text);
    this.offset += text.length;
    const lines = text.split('\n');
    if (lines.length === 1) {
      this.column += text.length;
      return;
    }
    this.line += lines.length - 1;
    this.column = lines.at(-1).length;
    for (let index = 1; index < lines.length; index += 1) {
      this.rows.push([]);
    }
  }

  appendCopy(step) {
    const source = this.sources.intern(step.source);
    let line = step.start.line;
    let column = step.start.column;
    for (const token of mappingTokens(step.text)) {
      this.mark({
        source,
        originalLine: line,
        originalColumn: column,
        name: token.name === null ? null : this.names.intern(token.name),
      });
      this.appendText(token.text);
      if (token.kind === 'break') {
        line += 1;
        column = 0;
      } else {
        column += token.length;
      }
    }
  }

  appendLiteral(text) {
    this.mark({ source: null });
    this.appendText(text);
  }

  append(step) {
    const start = this.position();
    const from = this.offset;
    if (step.kind === 'copy') {
      this.appendCopy(step);
    } else {
      this.appendLiteral(step.text);
    }
    this.pieces.push({
      id: step.id,
      kind: step.kind,
      source: step.source,
      originalStart: step.start ?? null,
      originalEnd: step.end ?? null,
      start,
      end: this.position(),
      from,
      until: this.offset,
    });
  }

  finish() {
    this.appendLiteral('\n//# sourceMappingURL=' + this.file + '.map\n');
    return {
      bundle: this.chunks.join(''),
      map: {
        version: 3,
        file: this.file,
        sources: this.sources.table,
        sourcesContent: this.sources.table.map(name => this.catalog.require(name).text),
        names: this.names.table,
        mappings: writeMappings(this.rows),
      },
      pieces: this.pieces.slice(),
    };
  }
}
