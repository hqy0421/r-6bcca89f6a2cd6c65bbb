import { digest } from '../origin/catalog.mjs';
import { comparePoints } from '../origin/text.mjs';
import { assess } from './decision.mjs';
import { checkReceipt } from './receipt-check.mjs';

function collate(parts) {
  const spans = [];
  for (const part of parts) {
    if (part.reason || !part.originalStart) {
      throw new Error('handoff includes a position without a copied origin');
    }
    const last = spans.at(-1);
    if (last && last.region === part.region && last.source === part.source
        && comparePoints(last.end, part.originalStart) === 0
        && comparePoints(last.generatedEnd, part.start) === 0) {
      last.end = part.originalEnd;
      last.generatedEnd = part.end;
      continue;
    }
    spans.push({
      source: part.source,
      region: part.region,
      start: part.originalStart,
      end: part.originalEnd,
      generatedStart: part.start,
      generatedEnd: part.end,
    });
  }
  return spans;
}

function makePacket(workspace, decision, run) {
  const { start, end } = decision.selection;
  const parts = workspace.trace.window(start, end);
  const spans = collate(parts);
  const excerpts = spans.map(span => {
    const source = workspace.catalog.excerpt(span.source, span.start, span.end);
    const emitted = workspace.trace.grid.slice(span.generatedStart, span.generatedEnd);
    if (emitted !== source.text) {
      throw new Error('receipt text cannot be explained by its origin');
    }
    const located = workspace.occurrences.locateCopy(span.region, span.generatedStart);
    if (!located) {
      throw new Error('receipt span cannot be matched to a registered copy');
    }
    return {
      ...source,
      region: span.region,
      copy: located.index,
      generatedStart: span.generatedStart,
      generatedEnd: span.generatedEnd,
    };
  });
  const ids = new Set(decision.assignments.flatMap(item => item.evidence));
  const witnesses = run.events.filter(event => ids.has(event.id)).map(event => {
    const located = workspace.occurrences.locateCopy(event.primary.region, event.primary.position);
    return {
      id: event.id,
      label: event.label,
      region: event.primary.region,
      copy: located ? located.index : -1,
      generated: event.primary.position,
      original: event.primary.original,
    };
  });
  const assignments = decision.assignments.map(item => ({
    region: item.region,
    owner: item.owner,
    source: item.source,
    copy: item.copy,
    generatedStart: item.generatedStart,
    generatedEnd: item.generatedEnd,
    units: item.units,
    evidence: item.evidence.slice(),
  }));
  return {
    build: workspace.id,
    file: workspace.manifest.file,
    run: run.id,
    selection: decision.selection,
    assignments,
    excerpts,
    witnesses,
  };
}

export class HandoffDesk {
  constructor(workspace, observations) {
    this.workspace = workspace;
    this.observations = observations;
    this.packets = new Map();
  }

  evaluate(selection, runId) {
    const run = runId ? this.observations.get(runId) : null;
    return assess(this.workspace, selection, run);
  }

  issue(selection, runId) {
    const run = runId ? this.observations.get(runId) : null;
    const decision = assess(this.workspace, selection, run);
    if (!decision.allowed) {
      return { decision, receipt: null };
    }
    const packet = makePacket(this.workspace, decision, run);
    const id = digest(JSON.stringify(packet));
    if (!this.packets.has(id)) {
      if (this.packets.size >= 512) {
        throw new Error('handoff notebook full');
      }
      const receipt = { id, ...packet };
      if (!checkReceipt(this.workspace, receipt).valid) {
        throw new Error('handoff packet failed consistency check');
      }
      this.packets.set(id, receipt);
    }
    return {
      decision,
      receipt: this.pickup(id),
    };
  }

  pickup(id) {
    const packet = this.packets.get(id);
    if (!packet) {
      throw new Error('handoff was not issued');
    }
    return structuredClone(packet);
  }

  inventory() {
    return [...this.packets.values()].map(packet => ({
      id: packet.id,
      run: packet.run,
      start: packet.selection.start,
      end: packet.selection.end,
      owners: [...new Set(packet.assignments.map(item => item.owner))],
      excerpts: packet.excerpts.length,
    }));
  }
}
