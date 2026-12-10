import { isDeepStrictEqual } from 'node:util';
import { digest, list } from '../origin/catalog.mjs';
import { point } from '../origin/text.mjs';
import { copyKey, readSelection } from './decision.mjs';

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
    const located = workspace.occurrences.locateCopy(excerpt.region, excerpt.generatedStart);
    if (!located || located.copy.from > generated.from || located.copy.until < generated.until) {
      addIssue(issues, 'receipt-copy-missing', excerpt.generatedStart);
    } else if (excerpt.copy !== located.index) {
      addIssue(issues, 'receipt-copy-mismatch', excerpt.generatedStart);
    }
    const key = copyKey(excerpt.region, excerpt.copy);
    totals.set(key, (totals.get(key) || 0) + generated.length);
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
    const located = location.reason
      ? null
      : workspace.occurrences.locateCopy(item.region, item.generated);
    if (!located) {
      addIssue(issues, 'receipt-witness-copy-missing', item.id);
    } else if (item.copy !== located.index) {
      addIssue(issues, 'receipt-witness-copy-mismatch', item.id);
    }
    seen.set(item.id, {
      ...item,
      copy: located ? located.index : item.copy,
    });
  }
  return seen;
}

function checkAssignments(workspace, packet, totals, witnesses, issues) {
  const keys = new Set();
  const used = new Set();
  for (const assignment of list(packet.assignments, 'receipt assignments')) {
    const key = copyKey(assignment.region, assignment.copy);
    if (keys.has(key)) {
      addIssue(issues, 'receipt-region-repeated', key);
    }
    keys.add(key);
    const region = workspace.regions.require(assignment.region);
    if (region.owner !== assignment.owner || region.source !== assignment.source
        || assignment.units !== totals.get(key)) {
      addIssue(issues, 'receipt-assignment-mismatch', key);
    }
    const copies = workspace.occurrences.list(assignment.region);
    const copy = copies[assignment.copy];
    if (!copy) {
      addIssue(issues, 'receipt-assignment-copy-missing', key);
    } else {
      const grid = workspace.trace.grid;
      const from = grid.offset(assignment.generatedStart);
      const until = grid.offset(assignment.generatedEnd);
      if (from < copy.from || until > copy.until) {
        addIssue(issues, 'receipt-assignment-copy-mismatch', key);
      }
    }
    const ids = list(assignment.evidence, 'assignment witness ids');
    if (!ids.length) {
      addIssue(issues, 'receipt-witness-missing', key);
    }
    for (const id of ids) {
      const witness = witnesses.get(id);
      if (used.has(id) || !witness || witness.region !== assignment.region
          || witness.copy !== assignment.copy) {
        addIssue(issues, 'receipt-invalid-witness-use', id);
      }
      used.add(id);
    }
  }
  for (const key of totals.keys()) {
    if (!keys.has(key)) {
      addIssue(issues, 'receipt-region-missing', key);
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
