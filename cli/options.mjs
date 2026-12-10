import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { point } from '../origin/text.mjs';

const sourceRoot = fileURLToPath(new URL('../', import.meta.url));

export const commands = {
  build: {
    summary: 'Compile an owned recipe and publish script, map and originals.',
    options: {
      workspace: { kind: 'path', fallback: path.join(sourceRoot, 'sample'), help: 'recipe and originals' },
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
    },
  },
  serve: {
    summary: 'Serve the selected local publication over loopback.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      port: { kind: 'port', fallback: 4177, help: 'loopback port, 0 selects a free port' },
    },
  },
  preflight: {
    summary: 'Inspect the relation between the placed pieces and published map.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      json: { kind: 'flag', help: 'emit JSON' },
    },
  },
  locate: {
    summary: 'Locate one generated position and show its owned source context.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      at: { kind: 'point', required: true, help: 'one-based LINE:COLUMN' },
      json: { kind: 'flag', help: 'emit JSON' },
    },
  },
  trace: {
    summary: 'Inspect coverage for a generated window or an explicit range.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      window: { kind: 'string', help: 'published window id' },
      from: { kind: 'point', help: 'one-based starting LINE:COLUMN' },
      to: { kind: 'point', help: 'one-based exclusive ending LINE:COLUMN' },
      json: { kind: 'flag', help: 'emit JSON' },
    },
  },
  occurrences: {
    summary: 'Find generated occurrences of a registered original region.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      region: { kind: 'string', required: true, help: 'original region id' },
      json: { kind: 'flag', help: 'emit JSON' },
    },
  },
  'check-receipt': {
    summary: 'Check a downloaded receipt against its local publication and source map.',
    options: {
      out: { kind: 'path', fallback: path.join(sourceRoot, 'dist'), help: 'publication root' },
      build: { kind: 'string', help: 'publication id, defaults to current' },
      receipt: { kind: 'path', required: true, help: 'path to received JSON' },
      json: { kind: 'flag', help: 'emit JSON' },
    },
  },
};

function coordinate(value) {
  const match = /^([1-9][0-9]*):([1-9][0-9]*)$/.exec(value);
  if (!match) {
    throw new Error('expected a positive LINE:COLUMN');
  }
  return point(Number(match[1]) - 1, Number(match[2]) - 1);
}

function convert(value, kind) {
  switch (kind) {
    case 'path':
      return path.resolve(value);
    case 'port': {
      const number = Number(value);
      if (!/^[0-9]+$/.test(value) || number > 65535) {
        throw new Error('expected a port from 0 to 65535');
      }
      return number;
    }
    case 'point':
      return coordinate(value);
    default:
      return value;
  }
}

function defaults(specifications) {
  const output = {};
  for (const [name, option] of Object.entries(specifications)) {
    if (option.fallback !== undefined) {
      output[name] = option.fallback;
    }
  }
  return output;
}

export function parseArguments(args) {
  const [name = 'help', ...rest] = args;
  if (name === '--help' || name === 'help') {
    if (rest.length > 1 || (rest.length && !Object.hasOwn(commands, rest[0]))) {
      throw new Error('expected help or help followed by a command');
    }
    return { command: 'help', options: { topic: rest[0] } };
  }
  if (!Object.hasOwn(commands, name)) {
    throw new Error('unknown command: ' + name);
  }
  if (rest.length === 1 && rest[0] === '--help') {
    return { command: 'help', options: { topic: name } };
  }
  const specs = commands[name].options;
  const options = defaults(specs);
  const seen = new Set();
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    const key = argument.slice(2);
    if (!argument.startsWith('--') || !Object.hasOwn(specs, key)) {
      throw new Error('unknown ' + name + ' argument: ' + argument);
    }
    if (seen.has(key)) {
      throw new Error('option repeated: ' + argument);
    }
    seen.add(key);
    const spec = specs[key];
    if (spec.kind === 'flag') {
      options[key] = true;
      continue;
    }
    const value = rest[++index];
    if (value === undefined || value.length === 0 || value.startsWith('--')) {
      throw new Error(argument + ' requires a value');
    }
    options[key] = convert(value, spec.kind);
  }
  for (const [key, spec] of Object.entries(specs)) {
    if (spec.required && !seen.has(key)) {
      throw new Error('expected --' + key);
    }
  }
  if (name === 'trace') {
    const named = Boolean(options.window);
    const ranged = Boolean(options.from && options.to);
    if (named === ranged || (named && (options.from || options.to))) {
      throw new Error('use --window or both --from and --to');
    }
  }
  return { command: name, options };
}

export function help(topic) {
  if (!topic) {
    return ['MapAtlas commands', ...Object.entries(commands).map(([name, spec]) =>
      '  ' + name.padEnd(16) + spec.summary), '  help COMMAND'].join('\n');
  }
  const spec = commands[topic];
  const flags = Object.entries(spec.options).map(([key, value]) => {
    const spelling = '--' + key + (value.kind === 'flag' ? '' : ' <' + value.kind + '>');
    return '  ' + spelling.padEnd(22) + value.help + (value.required ? ' (required)' : '');
  });
  return [topic, spec.summary, ...flags].join('\n');
}
