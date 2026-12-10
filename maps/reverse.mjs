import { comparePoints } from '../origin/text.mjs';

function adjacent(left, right) {
  return left.region === right.region
    && left.source === right.source
    && left.until === right.from
    && comparePoints(left.originalEnd, right.originalStart) === 0;
}

export class RegionOccurrences {
  constructor(trace) {
    this.trace = trace;
    this.byId = new Map();
    this.cache = null;
  }

  collect() {
    if (this.cache) {
      return this.cache;
    }
    const grid = this.trace.grid;
    const parts = this.trace.window(grid.position(0), grid.position(grid.text.length));
    const groups = [];
    for (const part of parts) {
      if (part.reason) {
        continue;
      }
      const last = groups.at(-1);
      if (last && adjacent(last, part)) {
        last.until = part.until;
        last.end = part.end;
        last.originalEnd = part.originalEnd;
        last.length += part.length;
        last.anchors += 1;
        continue;
      }
      groups.push({
        region: part.region,
        owner: part.owner,
        source: part.source,
        from: part.from,
        until: part.until,
        start: part.start,
        end: part.end,
        originalStart: part.originalStart,
        originalEnd: part.originalEnd,
        length: part.length,
        anchors: 1,
      });
    }
    for (const group of groups) {
      const occurrences = this.byId.get(group.region) || [];
      occurrences.push(group);
      this.byId.set(group.region, occurrences);
    }
    this.cache = groups;
    return groups;
  }

  list(region) {
    this.trace.regions.require(region);
    this.collect();
    return this.byId.get(region) || [];
  }

  locateCopy(region, position) {
    const copies = this.list(region);
    const offset = this.trace.grid.offset(position);
    const index = copies.findIndex(copy => copy.from <= offset && offset < copy.until);
    if (index < 0) {
      return null;
    }
    return { index, copy: copies[index] };
  }

  overview() {
    this.collect();
    return this.trace.regions.describe().map(region => {
      const occurrences = this.list(region.id);
      return {
        ...region,
        occurrences: occurrences.length,
        emittedUnits: occurrences.reduce((sum, item) => sum + item.length, 0),
        first: occurrences[0]?.start ?? null,
      };
    });
  }
}
