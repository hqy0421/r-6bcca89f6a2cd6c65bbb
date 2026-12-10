import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { digest, list, localSource, SourceCatalog } from '../origin/catalog.mjs';
import { RegionBook } from '../origin/regions.mjs';
import { MapDocument } from '../maps/document.mjs';
import { TraceIndex } from '../maps/trace.mjs';
import { RegionOccurrences } from '../maps/reverse.mjs';
import { AssemblyRecipe } from './recipe.mjs';
import { BundleWriter } from './writer.mjs';
import { verifyPublication } from './checks.mjs';

export async function loadWorkspace(directory) {
  const recipePath = path.join(directory, 'workspace.json');
  const definition = JSON.parse(await readFile(recipePath, 'utf8'));
  const sources = [];
  for (const item of list(definition.sourceFiles, 'source files')) {
    const name = localSource(item);
    const input = await readFile(path.join(directory, 'originals', name), 'utf8');
    sources.push({
      name,
      text: input.replace(/\r\n/g, '\n'),
    });
  }
  return createWorkspace(definition, sources);
}

export function createWorkspace(definition, sources) {
  const catalog = new SourceCatalog(sources);
  const regions = new RegionBook(catalog, definition.regions);
  const recipe = new AssemblyRecipe(definition, catalog, regions);
  const writer = new BundleWriter(recipe.file, catalog);
  for (const step of recipe.steps) {
    writer.append(step);
  }
  const product = writer.finish();
  const windows = recipe.placeWindows(product.pieces);
  const manifest = {
    format: 1,
    title: recipe.label,
    file: recipe.file,
    bundleHash: digest(product.bundle),
    mapHash: digest(JSON.stringify(product.map)),
    catalog: catalog.describe(),
    regions: regions.describe(),
    windows,
    pieces: product.pieces,
    sites: recipe.sites,
  };
  return openPublication(manifest, product.bundle, product.map, sources);
}

export function openPublication(manifest, bundle, rawMap, sources) {
  if (manifest.format !== 1) {
    throw new Error('unsupported publication manifest');
  }
  if (digest(bundle) !== manifest.bundleHash) {
    throw new Error('bundle differs from publication manifest');
  }
  if (digest(JSON.stringify(rawMap)) !== manifest.mapHash) {
    throw new Error('source map differs from publication manifest');
  }
  const catalog = new SourceCatalog(sources);
  const regions = new RegionBook(catalog, manifest.regions);
  const document = new MapDocument(rawMap, manifest.file, bundle, catalog);
  verifyPublication(manifest, document, catalog, regions);
  const trace = new TraceIndex(document, catalog, regions);
  const occurrences = new RegionOccurrences(trace);
  const id = digest(JSON.stringify(manifest));
  return {
    id,
    manifest,
    bundle,
    rawMap,
    catalog,
    regions,
    document,
    trace,
    occurrences,
  };
}
