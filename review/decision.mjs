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

function witnessesByRegion(run) {
  const byRegion = new Map();
  if (!run) {
    return byRegion;
  }
  for (const event of run.events) {
    if (event.reason || !event.primary?.region) {
      continue;
    }
    const region = event.primary.region;
    const events = byRegion.get(region) || [];
    events.push(event.id);
    byRegion.set(region, events);
  }
  return byRegion;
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
  const witnesses = witnessesByRegion(run);
  const issues = gapIssues(coverage.parts);
  const assignments = [];
  for (const [region, units] of Object.entries(coverage.regions)) {
    const definition = workspace.regions.require(region);
    const evidence = witnesses.get(region) || [];
    assignments.push({
      region,
      owner: definition.owner,
      source: definition.source,
      units,
      evidence: evidence.slice(),
    });
    if (!evidence.length) {
      issues.push({
        type: 'diagnostic',
        reason: 'missing-witness',
        region,
        owner: definition.owner,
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
