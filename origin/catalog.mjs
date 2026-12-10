import { createHash } from 'node:crypto';
import { TextGrid } from './text.mjs';

export function digest(content) {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

export function key(value, label) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value)) {
    throw new TypeError(label + ' needs a lowercase local identifier');
  }
  return value;
}

export function localSource(value) {
  if (typeof value !== 'string') {
    throw new TypeError('source name must be text');
  }
  const parts = value.split('/');
  if (parts.length > 8 || !parts.every(part => /^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(part))) {
    throw new Error('invalid workspace source name');
  }
  if (!value.endsWith('.js')) {
    throw new Error('expected a JavaScript source');
  }
  return value;
}

export function list(value, label) {
  if (!Array.isArray(value)) {
    throw new TypeError(label + ' needs an array');
  }
  return value;
}

export function distinct(items, label) {
  if (new Set(items).size !== items.length) {
    throw new Error('duplicate ' + label);
  }
  return items;
}

export class SourceCatalog {
  constructor(records) {
    this.documents = new Map();
    for (const entry of list(records, 'source records')) {
      const name = localSource(entry.name);
      if (this.documents.has(name)) {
        throw new Error('source registered twice: ' + name);
      }
      if (typeof entry.text !== 'string' || entry.text.length === 0) {
        throw new Error('empty source: ' + name);
      }
      if (entry.text.includes('\r')) {
        throw new Error('catalog requires LF-normalized content: ' + name);
      }
      const hash = digest(entry.text);
      this.documents.set(name, {
        name,
        text: entry.text,
        hash,
        grid: new TextGrid(entry.text, name),
      });
    }
    if (this.documents.size === 0) {
      throw new Error('empty source catalog');
    }
  }

  require(name) {
    const entry = this.documents.get(name);
    if (!entry) {
      throw new Error('source not in this build: ' + name);
    }
    return entry;
  }

  describe() {
    return [...this.documents.values()].map(entry => ({
      name: entry.name,
      digest: entry.hash,
      lines: entry.grid.lines.length,
      units: entry.text.length,
    }));
  }

  matches(name, content) {
    const entry = this.documents.get(name);
    if (!entry || typeof content !== 'string') {
      return false;
    }
    return entry.text === content;
  }

  excerpt(name, start, end) {
    const entry = this.require(name);
    const range = entry.grid.interval(start, end);
    return {
      source: name,
      digest: entry.hash,
      start: range.start,
      end: range.end,
      text: entry.text.slice(range.from, range.until),
    };
  }
}
