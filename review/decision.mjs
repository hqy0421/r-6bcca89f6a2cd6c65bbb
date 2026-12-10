import { readPoint } from '../origin/text.mjs';

export function readSelection(workspace, raw) {
  if (!raw || raw.build !== workspace.id) {
    throw new Error('select a window in the current build');
  }
  const start = readPoint(raw.start);
  const end = readPoint(raw.end);
  const range = workspace.trace.grid.interval(start, end);
  return {
    build: workspace.id,
    start: range.start,
    end: range.end,
    units: range.length,
  };
}

export function copyKey(region, copy) {
  return region + '#' + copy;
}

function witnessesByCopy(run, occurrences) {
  const byCopy = new Map();
  if (!run) {
    return byCopy;
  }
  for (const event of run.events) {
    if (event.reason || !event.primary?.region) {
      continue;
    }
    const found = occurrences.locateCopy(event.primary.region, event.primary.position);
    if (!found) {
      continue;
    }
    const key = copyKey(event.primary.region, found.index);
    const events = byCopy.get(key) || [];
    events.push(event.id);
    byCopy.set(key, events);
  }
  return byCopy;
}

function gapIssues(parts) {
  const issues = [];
  for (const part of parts) {
    if (!part.reason) {
      continue;
    }
    const last = issues.at(-1);
    if (last && last.reason === part.reason && last.until === part.from) {
      last.end = part.end;
      last.until = part.until;
      last.units += part.length;
      continue;
    }
    issues.push({
      type: 'coverage',
      reason: part.reason,
      start: part.start,
      end: part.end,
      from: part.from,
      until: part.until,
      units: part.length,
    });
  }
  return issues;
}

export function assess(workspace, selection, run) {
  const bounds = readSelection(workspace, selection);
  if (run && run.build !== bounds.build) {
    throw new Error('capture and selection belong to different builds');
  }
  const coverage = workspace.trace.inspect(bounds.start, bounds.end);
  const witnesses = witnessesByCopy(run, workspace.occurrences);
  const issues = gapIssues(coverage.parts);
  const copies = new Map();
  for (const part of coverage.parts) {
    if (part.reason || !part.region) {
      continue;
    }
    const found = workspace.occurrences.locateCopy(part.region, part.start);
    const copy = found ? found.index : -1;
    const key = copyKey(part.region, copy);
    const entry = copies.get(key) || {
      region: part.region,
      copy,
      generatedStart: part.start,
      generatedEnd: part.end,
      units: 0,
    };
    entry.units += part.length;
    entry.generatedEnd = part.end;
    copies.set(key, entry);
  }
  const assignments = [];
  for (const entry of copies.values()) {
    const definition = workspace.regions.require(entry.region);
    const key = copyKey(entry.region, entry.copy);
    const evidence = (witnesses.get(key) || []).slice();
    assignments.push({
      region: entry.region,
      owner: definition.owner,
      source: definition.source,
      copy: entry.copy,
      generatedStart: entry.generatedStart,
      generatedEnd: entry.generatedEnd,
      units: entry.units,
      evidence,
    });
    if (!evidence.length) {
      issues.push({
        type: 'diagnostic',
        reason: 'missing-witness',
        region: definition.id,
        owner: definition.owner,
        copy: entry.copy,
      });
    }
  }
  return {
    allowed: issues.length === 0 && assignments.length > 0,
    build: workspace.id,
    run: run?.id ?? null,
    selection: bounds,
    verified: coverage.verified,
    assignments,
    issues,
  };
}
