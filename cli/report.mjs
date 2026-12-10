import { pointLabel } from '../origin/text.mjs';

function interval(start, end) {
  return pointLabel(start) + '–' + pointLabel(end);
}

function reasons(problem) {
  return Object.entries(problem).map(([reason, units]) => reason + '=' + units).join(', ');
}

function row(label, value) {
  return '  ' + label.padEnd(19) + value;
}

export function readinessText(value) {
  const lines = [
    'Assembly preflight',
    row('Build', value.build),
    row('File', value.file),
    row('Copied units', value.copied),
    row('Literal units', value.literal),
    row('Attributed units', value.claimed),
    '',
    'Diagnostic sites',
  ];
  for (const item of value.seats) {
    lines.push('  ' + item.label + ' → ' + item.source + ' (' + item.owner + ')');
    for (const range of item.originalRanges) {
      lines.push('    ' + interval(range.start, range.end));
    }
  }
  lines.push('', 'Window readiness');
  for (const item of value.windows) {
    lines.push('  ' + item.id + ' ' + item.attributed + '/' + item.units + ' attributed');
    if (item.owners.length) {
      lines.push(row('Owners', item.owners.join(', ')));
    }
    if (Object.keys(item.problems).length) {
      lines.push(row('Coverage gaps', reasons(item.problems)));
    }
    if (item.waitingForSites.length) {
      lines.push(row('Undeclared sites', item.waitingForSites.join(', ')));
    }
  }
  if (value.issues.length) {
    lines.push('', 'Assembly findings');
    for (const item of value.issues) {
      lines.push('  ' + item.code + ' ' + (item.piece ?? item.site)
        + (item.start ? ' at ' + pointLabel(item.start) : ''));
    }
  }
  return lines.join('\n');
}

function sourceRows(rows, indent = '  ') {
  const width = String(rows.at(-1)?.line + 1 || '').length;
  return rows.map(item => {
    const number = String(item.line + 1).padStart(width);
    return indent + (item.current ? '> ' : '  ') + number + ' | ' + item.text;
  });
}

export function contextText(value) {
  const lines = ['Generated context', ...sourceRows(value.generated)];
  const loc = value.location;
  if (loc.reason) {
    lines.push('', row('Attribution', loc.reason));
  }
  if (loc.originalStart) {
    lines.push('', 'Original: ' + loc.source + ' ' + pointLabel(loc.originalStart));
    if (loc.owner) {
      lines.push(row('Responsible owner', loc.owner));
    }
    lines.push(...sourceRows(value.original));
  }
  return lines.join('\n');
}

export function coverageText(value) {
  const lines = [
    'Trace ' + interval(value.start, value.end),
    row('Attributed units', value.verified + '/' + value.units),
  ];
  for (const [region, units] of Object.entries(value.regions)) {
    lines.push(row(region, units));
  }
  if (Object.keys(value.problems).length) {
    lines.push(row('Coverage gaps', reasons(value.problems)));
  }
  lines.push('', 'Generated range · original range · responsibility');
  for (const part of value.parts) {
    const where = interval(part.start, part.end);
    const source = part.originalStart
      ? part.source + ' ' + interval(part.originalStart, part.originalEnd)
      : '—';
    const outcome = part.reason || part.region + ' / ' + part.owner;
    lines.push('  ' + where.padEnd(21) + ' ' + source + ' · ' + outcome);
  }
  return lines.join('\n');
}

export function occurrencesText(value) {
  const { region, occurrences } = value;
  const lines = [
    region.title,
    row('Owner', region.owner),
    row('Original', region.source + ' ' + interval(region.start, region.end)),
    row('Occurrences', occurrences.length),
  ];
  for (const item of occurrences) {
    const covered = interval(item.originalStart, item.originalEnd);
    lines.push('  ' + interval(item.start, item.end) + ' ← ' + covered + ' · ' + item.anchors + ' anchors');
  }
  return lines.join('\n');
}

export function receiptText(value) {
  const lines = [value.valid ? 'Receipt matches this publication.' : 'Receipt could not be verified.'];
  if (value.receipt) {
    lines.push(row('Receipt', value.receipt));
  }
  for (const issue of value.issues) {
    const detail = typeof issue.detail === 'object' ? JSON.stringify(issue.detail) : issue.detail;
    lines.push(row(issue.code, detail ?? ''));
  }
  return lines.join('\n');
}
