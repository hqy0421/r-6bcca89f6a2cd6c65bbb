import { fileURLToPath } from 'node:url';
import { loadWorkspace } from '../assembly/workspace.mjs';
import { point } from '../origin/text.mjs';

export const sample = fileURLToPath(new URL('../sample/', import.meta.url));
export const resource = 'http://127.0.0.1:4177/owned/sample/survey.js';

export async function fixture() {
  return loadWorkspace(sample);
}

export function selection(workspace, id) {
  const { start, end } = workspace.manifest.windows.find(window => window.id === id);
  return { build: workspace.id, start, end };
}

export function event(workspace, id, label, resourceName = resource, at = 4) {
  const piece = workspace.manifest.pieces.find(piece => piece.id === id);
  const observed = workspace.trace.grid.position(piece.from + 1);
  return {
    label,
    at,
    stack: 'Error: survey point\n    at survey (' + resourceName + ':'
      + (observed.line + 1) + ':' + (observed.column + 1) + ')\n    at shell (http://127.0.0.1:4177/client.mjs:1:1)',
  };
}

export function readings(workspace, events, resourceName = resource) {
  return {
    build: workspace.id,
    started: 3,
    finished: 7,
    resource: {
      name: resourceName,
      startTime: 1,
      responseEnd: 2,
      transferSize: 1337,
      decodedBodySize: 1037,
    },
    events,
  };
}

export function fullReadings(workspace, resourceName = resource) {
  const events = [
    event(workspace, 'east-copy', 'east-check', resourceName, 4),
    event(workspace, 'west-copy', 'west-check', resourceName, 5),
    event(workspace, 'seal-copy', 'close-check', resourceName, 6),
  ];
  return readings(workspace, events, resourceName);
}

export function repeatedReadings(workspace, resourceName = resource) {
  const events = [
    event(workspace, 'east-repeat', 'east-check', resourceName, 4),
    event(workspace, 'west-copy', 'west-check', resourceName, 5),
    event(workspace, 'seal-copy', 'close-check', resourceName, 6),
  ];
  return readings(workspace, events, resourceName);
}

export function atOffset(workspace, offset) {
  return workspace.trace.grid.position(offset);
}

export function rowRange(from, until, line = 0) {
  return [point(line, from), point(line, until)];
}
