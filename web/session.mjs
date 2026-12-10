import { randomUUID } from 'node:crypto';
import { ObservationLog } from '../diagnostics/observations.mjs';
import { HandoffDesk } from '../review/handoff.mjs';
import { readSelection } from '../review/decision.mjs';
import { readPoint } from '../origin/text.mjs';

export class WorkSession {
  constructor(workspace, resource) {
    this.workspace = workspace;
    this.observations = new ObservationLog(workspace, resource);
    this.handoff = new HandoffDesk(workspace, this.observations);
    this.id = randomUUID();
  }

  open() {
    const { manifest, document, occurrences } = this.workspace;
    return {
      session: this.id,
      build: this.workspace.id,
      title: manifest.title,
      resource: this.observations.resource,
      mapResource: this.observations.resource + '.map',
      map: document.describe(),
      windows: manifest.windows,
      pieces: manifest.pieces,
      sites: manifest.sites,
      regions: occurrences.overview(),
      text: this.workspace.bundle,
    };
  }

  inspect(input) {
    const bounds = readSelection(this.workspace, input);
    const inspection = this.workspace.trace.inspect(bounds.start, bounds.end);
    const context = this.workspace.trace.context(bounds.start);
    return {
      bounds,
      inspection,
      context,
      decision: this.handoff.evaluate(bounds, input.run),
    };
  }

  region(id) {
    const region = this.workspace.regions.require(id);
    const document = this.workspace.catalog.require(region.source);
    return {
      region,
      text: document.grid.slice(region.start, region.end),
      digest: document.hash,
      occurrences: this.workspace.occurrences.list(id),
    };
  }

  context(input) {
    const position = readPoint(input.position);
    return this.workspace.trace.context(position);
  }

  status() {
    return {
      captures: this.observations.summary(),
      handoffs: this.handoff.inventory(),
    };
  }
}

export class SessionShelf {
  constructor(workspace) {
    this.workspace = workspace;
    this.sessions = new Map();
    this.ttl = 4 * 60 * 60 * 1000;
  }

  prune(now) {
    for (const [id, item] of this.sessions) {
      if (now - item.touched > this.ttl) {
        this.sessions.delete(id);
      }
    }
  }

  allocate(resource) {
    const now = Date.now();
    this.prune(now);
    if (this.sessions.size >= 64) {
      throw new Error('local notebook limit reached');
    }
    const session = new WorkSession(this.workspace, resource);
    this.sessions.set(session.id, {
      session,
      touched: now,
    });
    return session;
  }

  require(id) {
    const now = Date.now();
    this.prune(now);
    const entry = this.sessions.get(id);
    if (!entry) {
      throw new Error('open a new workbench session');
    }
    entry.touched = now;
    return entry.session;
  }
}
