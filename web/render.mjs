function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) {
    element.textContent = text;
  }
  if (className) {
    element.className = className;
  }
  return element;
}

function position(value) {
  if (!value) {
    return '—';
  }
  return (value.line + 1) + ':' + (value.column + 1);
}

function extent(start, end) {
  return position(start) + ' → ' + position(end);
}

function table(headers, rows) {
  const element = node('table');
  const head = node('thead');
  const header = node('tr');
  for (const label of headers) {
    header.append(node('th', label));
  }
  head.append(header);
  element.append(head);
  const body = node('tbody');
  for (const data of rows) {
    const row = node('tr');
    for (const value of data) {
      const cell = node('td');
      if (value instanceof Node) {
        cell.append(value);
      } else {
        cell.textContent = String(value ?? '—');
      }
      row.append(cell);
    }
    body.append(row);
  }
  element.append(body);
  return element;
}

const reasons = {
  'unmapped': '没有映射锚点',
  'source-content': '源码正文未核实',
  'copy-mismatch': '生成片段与源码不一致',
  'unregistered': '未登记责任区',
  'line-break': '换行缺少来源证据',
  'outside-bundle': '超出构建范围',
  'no-bundle-frame': '无本脚本栈帧',
  'site-region': '现场与登记区不符',
  'unknown-site': '未登记现场',
  'missing-witness': '缺少该副本现场',
};

function copyLabel(item) {
  return item.copy === undefined || item.copy === null ? '—' : '副本 ' + (item.copy + 1);
}

function reason(code) {
  return reasons[code] ?? code;
}

function button(label, action) {
  const element = node('button', label);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

export function options(select, choices, value, label) {
  const items = choices.map(choice => {
    const item = node('option', label(choice));
    item.value = value(choice);
    return item;
  });
  select.replaceChildren(...items);
}

export function paintBuild(target, entry) {
  const map = entry.map;
  const heading = node('h2', map.file);
  const description = node('p', map.lines + ' 行 · ' + map.mapped + ' 个源锚点 · ' + map.unmapped + ' 个拼装锚点');
  const marks = table(['片段', '输入', '生成区间'], entry.pieces.map(piece => [
    piece.id,
    piece.source || '拼装器',
    extent(piece.start, piece.end),
  ]));
  target.replaceChildren(heading, description, marks);
}

export function paintInspection(target, result) {
  const { bounds, inspection, decision } = result;
  const heading = node('h3', extent(bounds.start, bounds.end));
  const summary = node('p', '已确认 ' + inspection.verified + ' / ' + inspection.units + ' 个 UTF-16 单元');
  const regionRows = decision.assignments.map(item => [
    item.region,
    copyLabel(item),
    item.owner,
    item.units,
    item.evidence.join(', ') || '待采集',
  ]);
  const children = [heading, summary, table(['责任区', '副本', '维护组', '覆盖长度', '现场'], regionRows)];
  if (decision.issues.length) {
    children.push(table(['待处理', '范围'], decision.issues.map(issue => [
      reason(issue.reason),
      issue.region ? issue.region + (issue.copy === undefined ? '' : ' · 副本 ' + (issue.copy + 1))
        : extent(issue.start, issue.end),
    ])));
  }
  const details = node('details');
  details.append(node('summary', '逐段映射'));
  details.append(table(['生成位置', '源码', '原位置', '区'], inspection.parts.map(part => [
    extent(part.start, part.end),
    part.source ?? reason(part.reason),
    position(part.originalStart),
    part.region ?? '—',
  ])));
  children.push(details);
  target.replaceChildren(...children);
}

export function paintContext(target, context) {
  const { location } = context;
  const heading = node('h3', position(location.start) + ' 的原位置');
  const source = node('p', location.source ?? reason(location.reason));
  const excerpt = node('pre');
  for (const row of context.original) {
    const line = node('div', (row.line + 1) + '  ' + row.text);
    if (row.current) {
      line.className = 'current';
    }
    excerpt.append(line);
  }
  target.replaceChildren(heading, source, excerpt);
}

export function paintRegion(target, value, select) {
  const { region, text, digest, occurrences } = value;
  const title = node('h3', region.title);
  const source = node('p', region.source + ' · ' + region.owner);
  source.title = digest;
  const original = node('pre', text);
  const rows = occurrences.map((item, index) => [
    index + 1,
    extent(item.originalStart, item.originalEnd),
    item.anchors,
    button(extent(item.start, item.end), () => select(item.start, item.end)),
  ]);
  target.replaceChildren(title, source, original, table(['副本', '源码范围', '段数', '选择生成范围'], rows));
}

export function paintCapture(target, run, focus) {
  const header = node('h3', run.id + ' · 浏览器现场');
  const duration = (run.finished - run.started).toFixed(2);
  const resource = node('p', '演练 ' + duration + ' ms · 脚本 ' + run.resource.decodedBodySize + ' 字节');
  const details = run.events.map(event => {
    const content = node('details');
    const summary = node('summary', event.label + ' · ' + (reason(event.reason) ?? event.primary.region));
    content.append(summary);
    if (event.frames.length) {
      content.append(table(['函数', '生成位置', '源码', '原位置'], event.frames.map(frame => [
        frame.functionName || '匿名',
        button(position(frame.position), () => focus(frame.position)),
        frame.source ?? reason(frame.reason),
        position(frame.original),
      ])));
    }
    return content;
  });
  target.replaceChildren(header, resource, ...details);
}

export function paintHistory(target, state, open) {
  const rows = state.handoffs.map(item => [
    item.run,
    extent(item.start, item.end),
    item.owners.join('、'),
    button('领取 ' + item.id.slice(0, 8), () => open(item.id)),
  ]);
  if (!rows.length) {
    target.replaceChildren(node('p', '本会话尚未签发交接包。'));
    return;
  }
  target.replaceChildren(table(['采集批', '生成范围', '维护组', '票号'], rows));
}

export function paintPacket(target, packet) {
  const title = node('h3', '已领取 ' + packet.id.slice(0, 12));
  const summary = node('p', packet.witnesses.length + ' 条现场证据 · ' + packet.excerpts.length + ' 个源码摘录');
  const items = packet.excerpts.map(item => {
    const group = node('details');
    group.append(node('summary', item.source + ' · ' + item.region + ' · 副本 ' + (item.copy + 1)
      + ' · ' + extent(item.start, item.end)));
    group.append(node('pre', item.text));
    return group;
  });
  const witnessTable = table(['现场', '责任区', '副本', '生成位置'], packet.witnesses.map(item => [
    item.label,
    item.region,
    item.copy + 1,
    position(item.generated),
  ]));
  const save = button('下载交接 JSON', () => {
    const body = new Blob([JSON.stringify(packet, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(body);
    const link = node('a');
    link.href = url;
    link.download = 'atlas-' + packet.id.slice(0, 12) + '.json';
    target.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  target.replaceChildren(title, summary, save, ...items, node('h4', '见证与副本对应'), witnessTable);
}
