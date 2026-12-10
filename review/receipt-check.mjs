import { isDeepStrictEqual } from 'node:util';
import { digest, list } from '../origin/catalog.mjs';
import { point } from '../origin/text.mjs';
import { readSelection } from './decision.mjs';

function addIssue(issues, code, detail) {
  issues.push({ code, detail });
}

function checkExcerpts(workspace, packet, bounds, issues) {
  const declared = list(packet.excerpts, 'receipt excerpts');
  const grid = workspace.trace.grid;
  let cursor = grid.offset(bounds.start);
  const limit = grid.offset(bounds.end);
  const totals = new Map();
  for (const excerpt of declared) {
    const generated = grid.interval(excerpt.generatedStart, excerpt.generatedEnd);
    const original = workspace.catalog.excerpt(excerpt.source, excerpt.start, excerpt.end);
    if (generated.from !== cursor || generated.until > limit) {
      addIssue(issues, 'receipt-gap', excerpt.generatedStart);
    }
    cursor = generated.until;
    if (original.text !== excerpt.text || original.digest !== excerpt.digest) {
      addIssue(issues, 'receipt-source-stale', excerpt.source);
    }
    if (grid.text.slice(generated.from, generated.until) !== original.text) {
      addIssue(issues, 'receipt-copy-mismatch', excerpt.generatedStart);
    }
    const trace = workspace.trace.window(generated.start, generated.end);
    const sourceGrid = workspace.catalog.require(excerpt.source).grid;
    const origin = sourceGrid.offset(excerpt.start);
    for (const part of trace) {
      if (part.reason || part.source !== excerpt.source || part.region !== excerpt.region
          || sourceGrid.offset(part.originalStart) !== origin + part.from - generated.from) {
        addIssue(issues, 'receipt-origin-mismatch', part.start);
        break;
      }
    }
    totals.set(excerpt.region, (totals.get(excerpt.region) || 0) + generated.length);
  }
  if (cursor !== limit || !declared.length) {
    addIssue(issues, 'receipt-incomplete', grid.position(cursor));
  }
  return totals;
}

function verifyWitnesses(workspace, packet, issues) {
  const declared = list(packet.witnesses, 'receipt witnesses');
  const sites = new Map(workspace.manifest.sites.map(site => [site.label, site.region]));
  const seen = new Map();
  for (const item of declared) {
    if (seen.has(item.id)) {
      addIssue(issues, 'receipt-witness-repeated', item.id);
    }
    const location = workspace.trace.locate(point(item.generated.line, item.generated.column));
    if (location.reason || location.region !== item.region || sites.get(item.label) !== item.region
        || !isDeepStrictEqual(location.originalStart, item.original)) {
      addIssue(issues, 'receipt-witness-mismatch', item.id);
    }
    seen.set(item.id, item);
  }
  return seen;
}

function checkAssignments(workspace, packet, totals, witnesses, issues) {
  const regions = new Set();
  const used = new Set();
  for (const assignment of list(packet.assignments, 'receipt assignments')) {
    if (regions.has(assignment.region)) {
      addIssue(issues, 'receipt-region-repeated', assignment.region);
    }
    regions.add(assignment.region);
    const region = workspace.regions.require(assignment.region);
    if (region.owner !== assignment.owner || region.source !== assignment.source
        || assignment.units !== totals.get(assignment.region)) {
      addIssue(issues, 'receipt-assignment-mismatch', assignment.region);
    }
    const ids = list(assignment.evidence, 'assignment witness ids');
    if (!ids.length) {
      addIssue(issues, 'receipt-witness-missing', assignment.region);
    }
    for (const id of ids) {
      if (used.has(id) || witnesses.get(id)?.region !== assignment.region) {
        addIssue(issues, 'receipt-invalid-witness-use', id);
      }
      used.add(id);
    }
  }
  for (const region of totals.keys()) {
    if (!regions.has(region)) {
      addIssue(issues, 'receipt-region-missing', region);
    }
  }
  for (const id of witnesses.keys()) {
    if (!used.has(id)) {
      addIssue(issues, 'receipt-witness-unused', id);
    }
  }
}

export function checkReceipt(workspace, packet) {
  const { id, ...content } = packet;
  const issues = [];
  if (id !== digest(JSON.stringify(content))) {
    addIssue(issues, 'receipt-digest', id);
  }
  if (packet.file !== workspace.manifest.file || packet.build !== workspace.id) {
    addIssue(issues, 'receipt-build', packet.build);
    return { valid: false, issues };
  }
  try {
    const bounds = readSelection(workspace, packet.selection);
    if (bounds.units !== packet.selection.units) {
      addIssue(issues, 'receipt-length', packet.selection.units);
    }
    const totals = checkExcerpts(workspace, packet, bounds, issues);
    const witnesses = verifyWitnesses(workspace, packet, issues);
    checkAssignments(workspace, packet, totals, witnesses, issues);
  } catch (error) {
    addIssue(issues, 'receipt-invalid', error.message);
  }
  return {
    valid: issues.length === 0,
    build: workspace.id,
    receipt: id,
    issues,
  };
}
