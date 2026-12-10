import { key, list } from './catalog.mjs';

function registerRegion(catalog, raw) {
  const document = catalog.require(raw.source);
  const bounds = document.grid.interval(raw.start, raw.end);
  return {
    id: key(raw.id, 'region'),
    owner: key(raw.owner, 'owner'),
    source: document.name,
    start: bounds.start,
    end: bounds.end,
    from: bounds.from,
    until: bounds.until,
    title: String(raw.title || raw.id),
  };
}

function firstEndingAfter(intervals, offset) {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (intervals[middle].until <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export class RegionBook {
  constructor(catalog, definitions) {
    this.catalog = catalog;
    this.byId = new Map();
    this.bySource = new Map();
    for (const raw of list(definitions, 'regions')) {
      const region = registerRegion(catalog, raw);
      if (this.byId.has(region.id)) {
        throw new Error('repeated region: ' + region.id);
      }
      this.byId.set(region.id, region);
      const group = this.bySource.get(region.source) || [];
      group.push(region);
      this.bySource.set(region.source, group);
    }
    for (const group of this.bySource.values()) {
      group.sort((a, b) => a.from - b.from);
      for (let index = 1; index < group.length; index += 1) {
        if (group[index].from < group[index - 1].until) {
          throw new Error('overlapping source regions: ' + group[index].id);
        }
      }
    }
  }

  require(id) {
    const region = this.byId.get(id);
    if (!region) {
      throw new Error('region not declared: ' + id);
    }
    return region;
  }

  at(source, position) {
    const offset = this.catalog.require(source).grid.offset(position);
    const group = this.bySource.get(source) || [];
    const index = firstEndingAfter(group, offset);
    const candidate = group[index];
    if (!candidate || offset < candidate.from) {
      return null;
    }
    return candidate;
  }

  cuts(source, position, length) {
    const grid = this.catalog.require(source).grid;
    const from = grid.offset(position);
    const until = from + length;
    if (length <= 0 || until > grid.text.length) {
      throw new RangeError('source cut outside registered text');
    }
    const group = this.bySource.get(source) || [];
    let cursor = from;
    let index = firstEndingAfter(group, cursor);
    const result = [];
    while (cursor < until) {
      const current = group[index];
      const covered = current && current.from <= cursor;
      const next = Math.min(until, covered ? current.until : (current?.from ?? until));
      result.push({
        delta: cursor - from,
        length: next - cursor,
        start: grid.position(cursor),
        end: grid.position(next),
        region: covered ? current.id : null,
        owner: covered ? current.owner : null,
      });
      cursor = next;
      if (covered) {
        index += 1;
      }
    }
    return result;
  }

  describe() {
    return [...this.byId.values()].map(region => ({
      id: region.id,
      title: region.title,
      owner: region.owner,
      source: region.source,
      start: region.start,
      end: region.end,
    }));
  }
}
