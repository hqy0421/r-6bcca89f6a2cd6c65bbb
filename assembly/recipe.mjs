import { distinct, key, list, localSource } from '../origin/catalog.mjs';

function literalStep(value) {
  if (typeof value.text !== 'string' || !value.text.length || value.text.includes('\r')) {
    throw new Error('expected nonempty LF-normalized glue');
  }
  return {
    id: key(value.id, 'piece'),
    kind: 'literal',
    text: value.text,
    source: null,
  };
}

function sourceStep(value, catalog) {
  const source = catalog.require(localSource(value.source));
  const start = value.start ?? source.grid.position(0);
  const end = value.end ?? source.grid.position(source.text.length);
  const range = source.grid.interval(start, end);
  return {
    id: key(value.id, 'piece'),
    kind: 'copy',
    text: source.text.slice(range.from, range.until),
    source: source.name,
    start: range.start,
    end: range.end,
  };
}

function validateWindow(raw, byId) {
  const id = key(raw.id, 'window');
  const first = byId.get(raw.first);
  const last = byId.get(raw.last);
  if (first === undefined || last === undefined || last < first) {
    throw new Error('window ' + id + ' has invalid piece bounds');
  }
  return {
    id,
    title: String(raw.title || id),
    first: raw.first,
    last: raw.last,
  };
}

export class AssemblyRecipe {
  constructor(raw, catalog, regions) {
    this.label = String(raw.label || 'Workspace rehearsal');
    this.file = localSource(raw.file);
    if (this.file.includes('/')) {
      throw new Error('bundle name must be a leaf filename');
    }
    this.steps = list(raw.steps, 'assembly steps').map(step => {
      if (step.kind === 'copy') {
        return sourceStep(step, catalog);
      }
      if (step.kind === 'literal') {
        return literalStep(step);
      }
      throw new Error('unknown assembly step: ' + step.kind);
    });
    if (!this.steps.length) {
      throw new Error('empty assembly plan');
    }
    const ids = distinct(this.steps.map(step => step.id), 'piece');
    const byId = new Map(ids.map((id, index) => [id, index]));
    this.windows = list(raw.windows, 'workbench windows').map(rawWindow => validateWindow(rawWindow, byId));
    distinct(this.windows.map(window => window.id), 'window');
    this.sites = list(raw.sites, 'diagnostic sites').map(site => {
      const region = regions.require(site.region);
      return {
        label: key(site.label, 'site label'),
        region: region.id,
      };
    });
    distinct(this.sites.map(site => site.label), 'site label');
  }

  placeWindows(pieces) {
    const byId = new Map(pieces.map(piece => [piece.id, piece]));
    return this.windows.map(window => ({
      id: window.id,
      title: window.title,
      start: byId.get(window.first).start,
      end: byId.get(window.last).end,
    }));
  }
}
