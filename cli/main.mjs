import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { help, parseArguments } from './options.mjs';
import { loadWorkspace } from '../assembly/workspace.mjs';
import { publish, readPublication } from '../assembly/publication.mjs';
import { readiness } from '../review/readiness.mjs';
import { checkReceipt } from '../review/receipt-check.mjs';
import { serveWorkspace } from '../web/server.mjs';
import {
  contextText,
  coverageText,
  occurrencesText,
  readinessText,
  receiptText,
} from './report.mjs';

function show(value, renderer, json) {
  process.stdout.write((json ? JSON.stringify(value, null, 2) : renderer(value)) + '\n');
}

async function build(options) {
  const workspace = await loadWorkspace(options.workspace);
  new Script(workspace.bundle, { filename: workspace.manifest.file });
  const result = readiness(workspace);
  if (result.issues.length) {
    show(result, readinessText, false);
    throw new Error('assembly does not agree with the emitted map');
  }
  const directory = await publish(workspace, options.out);
  const map = workspace.document.describe();
  console.log('Built ' + map.file + ' with ' + map.mapped + ' mapped anchors');
  console.log(directory);
}

async function serve(workspace, port) {
  const server = await serveWorkspace(workspace, port);
  console.log('MapAtlas available at ' + server.origin);
  const stop = async () => {
    try {
      await server.close();
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

function trace(workspace, options) {
  let start = options.from;
  let end = options.to;
  if (options.window) {
    const window = workspace.manifest.windows.find(item => item.id === options.window);
    if (!window) {
      throw new Error('unknown publication window: ' + options.window);
    }
    ({ start, end } = window);
  }
  const result = workspace.trace.inspect(start, end);
  show(result, coverageText, options.json);
}

function occurrences(workspace, options) {
  const region = workspace.regions.require(options.region);
  const copies = workspace.occurrences.list(region.id);
  show({ region, occurrences: copies }, occurrencesText, options.json);
}

async function verifyReceipt(workspace, options) {
  const packet = JSON.parse(await readFile(options.receipt, 'utf8'));
  const result = checkReceipt(workspace, packet);
  show(result, receiptText, options.json);
  if (!result.valid) {
    process.exitCode = 1;
  }
}

async function run() {
  const { command, options } = parseArguments(process.argv.slice(2));
  if (command === 'help') {
    console.log(help(options.topic));
    return;
  }
  if (command === 'build') {
    await build(options);
    return;
  }
  const workspace = await readPublication(options.out, options.build);
  switch (command) {
    case 'serve':
      await serve(workspace, options.port);
      break;
    case 'preflight': {
      const result = readiness(workspace);
      show(result, readinessText, options.json);
      if (result.issues.length) {
        process.exitCode = 1;
      }
      break;
    }
    case 'locate':
      show(workspace.trace.context(options.at), contextText, options.json);
      break;
    case 'trace':
      trace(workspace, options);
      break;
    case 'occurrences':
      occurrences(workspace, options);
      break;
    case 'check-receipt':
      await verifyReceipt(workspace, options);
      break;
  }
}

try {
  await run();
} catch (error) {
  console.error('MapAtlas: ' + error.message);
  process.exitCode = 1;
}
