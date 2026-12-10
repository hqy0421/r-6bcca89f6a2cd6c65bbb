import { point } from '../origin/text.mjs';

function locationOf(line) {
  const source = line.trim();
  if (!source.startsWith('at ')) {
    return null;
  }
  let body = source.slice(3);
  let name = '';
  if (body.endsWith(')')) {
    const split = body.lastIndexOf(' (');
    if (split < 0) {
      return null;
    }
    name = body.slice(0, split);
    body = body.slice(split + 2, -1);
  }
  const match = /^(.+):([0-9]+):([0-9]+)$/.exec(body);
  if (!match) {
    return null;
  }
  const lineNumber = Number(match[2]);
  const columnNumber = Number(match[3]);
  if (!Number.isSafeInteger(lineNumber) || !Number.isSafeInteger(columnNumber)) {
    return null;
  }
  if (lineNumber < 1 || columnNumber < 1) {
    return null;
  }
  return {
    name,
    resource: match[1],
    position: point(lineNumber - 1, columnNumber - 1),
  };
}

export function ownFrames(stack, resource) {
  if (typeof stack !== 'string' || stack.length > 16384) {
    throw new Error('expected a bounded Chromium diagnostic stack');
  }
  const matches = [];
  for (const [index, line] of stack.split('\n').entries()) {
    const frame = locationOf(line);
    if (frame && frame.resource === resource) {
      matches.push({
        index,
        functionName: frame.name,
        position: frame.position,
      });
    }
  }
  return matches;
}

export function traceFrame(workspace, frame) {
  let location;
  try {
    location = workspace.trace.locate(frame.position);
  } catch (error) {
    if (!(error instanceof RangeError)) {
      throw error;
    }
    return {
      ...frame,
      reason: 'outside-bundle',
      region: null,
    };
  }
  return {
    ...frame,
    reason: location.reason,
    region: location.region,
    owner: location.owner ?? null,
    source: location.source ?? null,
    original: location.originalStart ?? null,
    name: location.name ?? null,
  };
}

export function diagnoseStack(workspace, stack, resource) {
  const frames = ownFrames(stack, resource);
  const resolved = frames.map(frame => traceFrame(workspace, frame));
  const primary = resolved[0] ?? null;
  return {
    frames: resolved,
    primary,
    reason: primary ? primary.reason : 'no-bundle-frame',
  };
}
