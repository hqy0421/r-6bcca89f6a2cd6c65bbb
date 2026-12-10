import { key, list } from '../origin/catalog.mjs';
import { diagnoseStack } from './stack.mjs';

function clock(value, label) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('invalid browser clock: ' + label);
  }
  return value;
}

function resourceTiming(raw, url) {
  if (!raw || raw.name !== url) {
    throw new Error('resource observation belongs to another script');
  }
  const start = clock(raw.startTime, 'resource start');
  const end = clock(raw.responseEnd, 'response end');
  if (end < start) {
    throw new Error('resource ended before it started');
  }
  return {
    name: url,
    startTime: start,
    responseEnd: end,
    duration: end - start,
    transferSize: clock(raw.transferSize, 'transfer size'),
    decodedBodySize: clock(raw.decodedBodySize, 'decoded size'),
  };
}

export class ObservationLog {
  constructor(workspace, resource) {
    this.workspace = workspace;
    this.resource = resource;
    this.sites = new Map(workspace.manifest.sites.map(item => [item.label, item.region]));
    this.runs = [];
    this.next = 1;
  }

  collect(batch) {
    if (!batch || batch.build !== this.workspace.id) {
      throw new Error('observation build does not match this workspace');
    }
    const timing = resourceTiming(batch.resource, this.resource);
    const started = clock(batch.started, 'rehearsal start');
    const finished = clock(batch.finished, 'rehearsal finish');
    if (finished < started || started < timing.responseEnd) {
      throw new Error('rehearsal timing conflicts with its script load');
    }
    const input = list(batch.events, 'rehearsal events');
    if (!input.length || input.length > 128) {
      throw new Error('expected 1 through 128 diagnostic events');
    }
    let previous = started;
    const events = input.map((raw, index) => {
      const at = clock(raw.at, 'event');
      if (at < previous || at > finished) {
        throw new Error('event is outside capture sequence');
      }
      previous = at;
      const label = key(raw.label, 'diagnostic label');
      const trace = diagnoseStack(this.workspace, raw.stack, this.resource);
      const expected = this.sites.get(label) ?? null;
      let reason = trace.reason;
      if (!reason && !expected) {
        reason = 'unknown-site';
      } else if (!reason && trace.primary.region !== expected) {
        reason = 'site-region';
      }
      return {
        id: 'r' + this.next + '-e' + (index + 1),
        label,
        at,
        expected,
        ...trace,
        reason,
      };
    });
    if (this.runs.length >= 128) {
      throw new Error('capture notebook full; start a new session');
    }
    const run = {
      id: 'r' + this.next,
      build: batch.build,
      resource: timing,
      started,
      finished,
      events,
    };
    this.next += 1;
    this.runs.push(run);
    return structuredClone(run);
  }

  get(id) {
    const run = this.runs.find(item => item.id === id);
    if (!run) {
      throw new Error('capture does not exist in this session');
    }
    return structuredClone(run);
  }

  summary() {
    return this.runs.map(run => {
      const accepted = run.events.filter(event => !event.reason);
      return {
        id: run.id,
        duration: run.finished - run.started,
        labels: run.events.map(event => event.label),
        accepted: accepted.length,
        total: run.events.length,
        regions: [...new Set(accepted.map(event => event.primary.region))],
      };
    });
  }
}
