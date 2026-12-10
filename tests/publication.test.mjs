import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { publish, readPublication } from '../assembly/publication.mjs';
import { openPublication } from '../assembly/workspace.mjs';
import { digest } from '../origin/catalog.mjs';
import { readiness } from '../review/readiness.mjs';
import { parseArguments } from '../cli/options.mjs';
import { fixture } from './fixtures.mjs';

const sourceDirectory = fileURLToPath(new URL('../', import.meta.url));

test('publication is reproducible and reopen verifies exact copied inputs', async () => {
  const root = await mkdtemp(path.join(sourceDirectory, '.atlas-test-'));
  try {
    const a = await fixture();
    const b = await fixture();
    assert.equal(a.id, b.id);
    const directory = await publish(a, root);
    assert.equal(await publish(b, root), directory);
    assert.equal((await readPublication(root)).id, a.id);
    assert.equal((await readPublication(root, b.id)).rawMap.mappings, a.rawMap.mappings);
    const filename = path.join(directory, 'originals', 'survey', 'east.js');
    const original = await readFile(filename, 'utf8');
    await writeFile(filename, original + '\n// editorial note\n');
    await assert.rejects(() => readPublication(root), /source body differs/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('publication validation rejects piece placement inconsistent with bundle', async () => {
  const workspace = await fixture();
  const manifest = structuredClone(workspace.manifest);
  manifest.pieces[1].from += 1;
  const sources = [...workspace.catalog.documents.values()];
  assert.throws(
    () => openPublication(manifest, workspace.bundle, workspace.rawMap, sources),
    /recorded position/,
  );
});

test('build preflight notices copied words whose file text stays intact but map is absent', async () => {
  const workspace = await fixture();
  const rawMap = { ...workspace.rawMap, mappings: '' };
  const manifest = { ...workspace.manifest, mapHash: digest(JSON.stringify(rawMap)) };
  const unindexed = openPublication(manifest, workspace.bundle, rawMap, [...workspace.catalog.documents.values()]);
  assert.ok(readiness(unindexed).issues.some(item => item.code === 'unmapped' && item.piece === 'east-copy'));
  assert.equal(readiness(workspace).issues.length, 0);
});

test('CLI accepts named ranges or complete exclusive bounds, but never both', () => {
  assert.equal(parseArguments(['trace', '--window', 'transect']).options.window, 'transect');
  assert.deepEqual(parseArguments(['trace', '--from', '1:2', '--to', '2:1']).options.to, {
    line: 1, column: 0,
  });
  assert.throws(() => parseArguments(['trace', '--from', '1:2']), /both/);
  assert.throws(() => parseArguments(['trace', '--window', 'transect', '--to', '2:1']), /both/);
  assert.throws(() => parseArguments(['serve', '--port', '-1']), /port/);
});
