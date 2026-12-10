export function readiness(workspace) {
  const { catalog, trace, occurrences, manifest } = workspace;
  const regions = new Map(occurrences.overview().map(region => [region.id, region]));
  const issues = [];
  const reservedUnits = new Map();
  let copied = 0;
  let literal = 0;
  for (const piece of manifest.pieces) {
    const size = piece.until - piece.from;
    const coverage = trace.inspect(piece.start, piece.end);
    if (piece.kind === 'literal') {
      literal += size;
      const anchored = coverage.parts.filter(part => part.originalStart);
      if (anchored.length) {
        issues.push({
          code: 'literal-attributed',
          piece: piece.id,
          units: anchored.reduce((total, part) => total + part.length, 0),
        });
      }
      continue;
    }
    copied += size;
    const source = catalog.require(piece.source);
    const original = source.grid.offset(piece.originalStart);
    for (const part of coverage.parts) {
      if (!part.originalStart) {
        issues.push({
          code: part.reason,
          piece: piece.id,
          start: part.start,
          units: part.length,
        });
        continue;
      }
      if (part.source !== piece.source || source.grid.offset(part.originalStart) !== original + part.from - piece.from) {
        issues.push({
          code: 'copy-anchor-disagrees',
          piece: piece.id,
          start: part.start,
          units: part.length,
        });
        continue;
      }
      if (part.region) {
        reservedUnits.set(part.region, (reservedUnits.get(part.region) || 0) + part.length);
      }
    }
  }
  const seats = manifest.sites.map(site => {
    const region = regions.get(site.region);
    return {
      label: site.label,
      source: region.source,
      region: region.id,
      owner: region.owner,
      occurrences: region.occurrences,
      originalRanges: occurrences.list(region.id).map(occurrence => ({
        start: occurrence.originalStart,
        end: occurrence.originalEnd,
      })),
    };
  });
  for (const seat of seats) {
    if (!seat.occurrences) {
      issues.push({ code: 'diagnostic-not-emitted', site: seat.label, region: seat.region });
    }
  }
  const windows = manifest.windows.map(window => {
    const coverage = trace.inspect(window.start, window.end);
    const owners = new Set(Object.keys(coverage.regions).map(id => regions.get(id).owner));
    const labels = new Set(seats.map(seat => seat.region));
    return {
      id: window.id,
      title: window.title,
      units: coverage.units,
      attributed: coverage.verified,
      owners: [...owners],
      problems: coverage.problems,
      waitingForSites: Object.keys(coverage.regions).filter(id => !labels.has(id)),
    };
  });
  return {
    build: workspace.id,
    file: manifest.file,
    copied,
    literal,
    claimed: [...reservedUnits.values()].reduce((sum, count) => sum + count, 0),
    seats,
    windows,
    issues,
  };
}
