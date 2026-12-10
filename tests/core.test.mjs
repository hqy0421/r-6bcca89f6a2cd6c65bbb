import assert from 'node:assert/strict';
import { SourceMap } from 'node:module';
import test from 'node:test';
import { SourceCatalog } from '../origin/catalog.mjs';
import { RegionBook } from '../origin/regions.mjs';
import { TextGrid, point } from '../origin/text.mjs';
import { MapDocument } from '../maps/document.mjs';
import { readMappings, writeMappings } from '../maps/mappings.mjs';
import { TraceIndex } from '../maps/trace.mjs';
import { encodeDelta, decodeFields } from '../maps/vlq.mjs';
import { fixture, rowRange, selection } from './fixtures.mjs';

test('half-open UTF-16 ranges distinguish a row ending from next row beginning', () => {
  const grid = new TextGrid('春🌱\n夏\n');
  assert.equal(grid.offset(point(0, 3)), 3);
  assert.equal(grid.offset(point(1, 0)), 4);
  assert.equal(grid.slice(point(0, 1), point(0, 3)), '🌱');
  assert.deepEqual(grid.position(3), point(0, 3));
  assert.deepEqual(grid.position(6), point(2, 0));
  assert.equal([...grid.rows(point(0, 3), point(1, 0))][0].text, '\n');
  assert.throws(() => grid.offset(point(0, 4)), /outside line/);
  assert.throws(() => grid.interval(point(1, 0), point(1, 0)), /nonempty/);
});

test('VLQ codec preserves signed deltas and rejects malformed fields', () => {
  for (const value of [-2147483647, -1073, -32, -1, 0, 1, 31, 1073, 2147483647]) {
    assert.deepEqual(decodeFields(encodeDelta(value)), [value]);
  }
  assert.throws(() => decodeFields('g'), /unfinished/);
  assert.throws(() => decodeFields('AA'), /field segment/);
  assert.throws(() => encodeDelta(2147483648), /range/);
  assert.throws(() => decodeFields('!'), /base64/);
});

test('standard mappings preserve original and name accumulators across unmapped and empty rows', () => {
  const rows = [
    [{ column: 0, source: 1, originalLine: 3, originalColumn: 12, name: 1 }, { column: 5, source: null }],
    [],
    [{ column: 2, source: 0, originalLine: 1, originalColumn: 3, name: 0 }],
  ];
  const encoded = writeMappings(rows);
  assert.equal(encoded, 'ACGYC,K;;EDFTD');
  assert.deepEqual(readMappings(encoded, 2, 2), rows);
  assert.throws(() => readMappings('AAAA,AAAA', 1, 0), /increase/);
});

test('trace splits a copied token at a responsibility boundary even with one v3 anchor', () => {
  const catalog = new SourceCatalog([{ name: 'plot.js', text: 'eastwest' }]);
  const regions = new RegionBook(catalog, [
    { id: 'east', owner: 'a', source: 'plot.js', start: point(0, 0), end: point(0, 4) },
    { id: 'west', owner: 'b', source: 'plot.js', start: point(0, 4), end: point(0, 8) },
  ]);
  const map = new MapDocument({
    version: 3, file: 'sample.js', mappings: 'AAAA', sources: ['plot.js'], names: [], sourcesContent: ['eastwest'],
  }, 'sample.js', 'eastwest', catalog);
  const trace = new TraceIndex(map, catalog, regions);
  const result = trace.inspect(...rowRange(2, 6));
  assert.deepEqual(result.regions, { east: 2, west: 2 });
  assert.deepEqual(result.parts.map(part => part.originalStart.column), [2, 4]);
  assert.equal(trace.locate(point(0, 8)).reason, 'end-of-file');
});

test('ordinary stale source content does not create a verified region', () => {
  const catalog = new SourceCatalog([{ name: 'plot.js', text: 'east' }]);
  const map = new MapDocument({
    version: 3, file: 'sample.js', mappings: 'AAAA', sources: ['plot.js'], names: [], sourcesContent: ['west'],
  }, 'sample.js', 'east', catalog);
  const trace = new TraceIndex(map, catalog, new RegionBook(catalog, []));
  assert.deepEqual(trace.inspect(...rowRange(0, 4)).problems, { 'source-content': 4 });
});

test('one line contains two copied sources in the sample and a later literal stays unmapped', async () => {
  const workspace = await fixture();
  const east = workspace.manifest.pieces.find(piece => piece.id === 'east-copy');
  const west = workspace.manifest.pieces.find(piece => piece.id === 'west-copy');
  assert.deepEqual(east.end, west.start);
  assert.notEqual(west.start.column, 0);
  assert.equal(workspace.trace.locate(west.start).region, 'west');
  const window = selection(workspace, 'cross-margin');
  assert.equal(workspace.trace.inspect(window.start, window.end).problems.unmapped, 26);
});

test('Node native v3 decoder agrees on both sides of the shared generated row', async () => {
  const workspace = await fixture();
  const west = workspace.manifest.pieces.find(piece => piece.id === 'west-copy');
  const standard = new SourceMap(workspace.rawMap);
  const left = standard.findEntry(west.start.line, west.start.column - 1);
  const right = standard.findEntry(west.start.line, west.start.column);
  assert.equal(left.originalSource, 'survey/east.js');
  assert.equal(right.originalSource, 'survey/west.js');
  assert.equal(right.originalLine, 0);
  assert.equal(right.originalColumn, 0);
});

test('source lookup returns two independently selectable east occurrences', async () => {
  const workspace = await fixture();
  const copies = workspace.occurrences.list('east');
  assert.equal(copies.length, 2);
  for (const copy of copies) {
    assert.equal(copy.length, workspace.catalog.require('survey/east.js').text.trimEnd().length);
    assert.deepEqual(copy.originalStart, point(0, 0));
    assert.equal(workspace.trace.locate(copy.start).region, 'east');
  }
});
