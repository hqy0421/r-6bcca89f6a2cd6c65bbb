import { mkdir, readFile, rename, rm, writeFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { localSource } from '../origin/catalog.mjs';
import { openPublication } from './workspace.mjs';

function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

function publicationId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) {
    throw new Error('invalid local publication id');
  }
  return value;
}

async function readJSON(file) {
  const content = await readFile(file, 'utf8');
  return JSON.parse(content);
}

async function stageFiles(workspace, directory) {
  const { manifest, rawMap, bundle, catalog } = workspace;
  await writeFile(path.join(directory, manifest.file), bundle);
  await writeFile(path.join(directory, manifest.file + '.map'), json(rawMap));
  await writeFile(path.join(directory, 'publication.json'), json(manifest));
  for (const source of catalog.documents.values()) {
    const filename = path.join(directory, 'originals', source.name);
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, source.text);
  }
}

export async function publish(workspace, directory) {
  await mkdir(directory, { recursive: true });
  const temporary = await mkdtemp(path.join(directory, '.staging-'));
  const target = path.join(directory, publicationId(workspace.id));
  try {
    await stageFiles(workspace, temporary);
    try {
      await rename(temporary, target);
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) {
        throw error;
      }
      await readPublication(directory, workspace.id);
    }
    const pointer = path.join(temporary + '.json');
    try {
      await writeFile(pointer, json({ current: workspace.id }));
      await rename(pointer, path.join(directory, 'current.json'));
    } finally {
      await rm(pointer, { force: true });
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return target;
}

export async function readPublication(directory, requestedId = null) {
  const id = publicationId(requestedId ?? (await readJSON(path.join(directory, 'current.json'))).current);
  const target = path.join(directory, id);
  const manifest = await readJSON(path.join(target, 'publication.json'));
  const file = localSource(manifest.file);
  const bundle = await readFile(path.join(target, file), 'utf8');
  const rawMap = await readJSON(path.join(target, file + '.map'));
  const sources = [];
  for (const descriptor of manifest.catalog) {
    const name = localSource(descriptor.name);
    const text = await readFile(path.join(target, 'originals', name), 'utf8');
    sources.push({ name, text });
  }
  const opened = openPublication(manifest, bundle, rawMap, sources);
  if (opened.id !== id) {
    throw new Error('publication directory and manifest disagree');
  }
  return opened;
}
