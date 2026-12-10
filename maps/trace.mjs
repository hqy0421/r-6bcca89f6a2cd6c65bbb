import { point } from '../origin/text.mjs';

function missing(grid, from, until, reason, source = null) {
  return {
    from,
    until,
    start: grid.position(from),
    end: grid.position(until),
    reason,
    source,
    region: null,
    owner: null,
    length: until - from,
  };
}

export class TraceIndex {
  constructor(document, catalog, regions) {
    this.map = document;
    this.catalog = catalog;
    this.regions = regions;
    this.grid = document.generated;
  }

  copyRun(line, run, start, end, newline = false) {
    const from = this.grid.starts[line] + start;
    const until = this.grid.starts[line] + end;
    if (run.reason) {
      return [missing(this.grid, from, until, run.reason, run.source)];
    }
    const original = this.catalog.require(run.source);
    const sourceRow = original.grid.line(run.original.line);
    let column = run.original.column + start - run.start;
    if (newline) {
      if (run.start !== start || run.original.column !== sourceRow.length) {
        return [missing(this.grid, from, until, 'line-break')];
      }
    } else {
      const actual = this.grid.line(line).slice(run.start, run.end);
      const reference = sourceRow.slice(run.original.column, run.original.column + actual.length);
      if (actual !== reference) {
        return [missing(this.grid, from, until, 'copy-mismatch', run.source)];
      }
    }
    const originalStart = point(run.original.line, column);
    const sourceOffset = original.grid.offset(originalStart);
    if (newline && original.text[sourceOffset] !== '\n') {
      return [missing(this.grid, from, until, 'line-break')];
    }
    return this.regions.cuts(run.source, originalStart, until - from).map(cut => {
      const offset = from + cut.delta;
      return {
        from: offset,
        until: offset + cut.length,
        start: this.grid.position(offset),
        end: this.grid.position(offset + cut.length),
        length: cut.length,
        source: run.source,
        name: run.name,
        originalStart: cut.start,
        originalEnd: cut.end,
        region: cut.region,
        owner: cut.owner,
        reason: cut.region ? null : 'unregistered',
      };
    });
  }

  window(start, end) {
    const result = [];
    for (const row of this.grid.rows(start, end)) {
      if (row.newline) {
        const run = this.map.runAt(point(row.line, row.start));
        result.push(...this.copyRun(row.line, run, row.start, row.end, true));
        continue;
      }
      for (const part of this.map.runs(row.line, row.start, row.end)) {
        result.push(...this.copyRun(row.line, part.run, part.start, part.end));
      }
    }
    return result;
  }

  locate(position) {
    const offset = this.grid.offset(position);
    if (offset === this.grid.text.length) {
      return {
        start: position,
        end: position,
        reason: 'end-of-file',
        region: null,
      };
    }
    return this.window(position, this.grid.position(offset + 1))[0];
  }

  inspect(start, end) {
    const range = this.grid.interval(start, end);
    const parts = this.window(start, end);
    const regions = new Map();
    const problems = new Map();
    let verified = 0;
    for (const part of parts) {
      if (part.reason) {
        problems.set(part.reason, (problems.get(part.reason) || 0) + part.length);
      } else {
        verified += part.length;
        regions.set(part.region, (regions.get(part.region) || 0) + part.length);
      }
    }
    return {
      start,
      end,
      units: range.length,
      verified,
      regions: Object.fromEntries(regions),
      problems: Object.fromEntries(problems),
      parts,
    };
  }

  context(position) {
    const location = this.locate(position);
    const source = location.originalStart ? this.catalog.require(location.source) : null;
    return {
      generated: this.grid.context(position),
      location,
      original: source ? source.grid.context(location.originalStart) : [],
    };
  }
}
