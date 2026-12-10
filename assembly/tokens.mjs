function category(character) {
  if (character === '\n') {
    return 'break';
  }
  if (/[A-Za-z_$]/.test(character)) {
    return 'word';
  }
  if (/[0-9]/.test(character)) {
    return 'number';
  }
  if (character === ' ' || character === '\t') {
    return 'spacing';
  }
  return 'symbol';
}

function extend(text, index, kind) {
  let cursor = index;
  while (cursor < text.length) {
    const character = text[cursor];
    if (kind === 'word' && /[A-Za-z0-9_$]/.test(character)) {
      cursor += 1;
      continue;
    }
    if (kind === 'number' && /[0-9]/.test(character)) {
      cursor += 1;
      continue;
    }
    if (kind === 'spacing' && (character === ' ' || character === '\t')) {
      cursor += 1;
      continue;
    }
    break;
  }
  return cursor;
}

// Token boundaries improve DevTools anchors. Emission always copies the input verbatim.
export function* mappingTokens(text) {
  let index = 0;
  while (index < text.length) {
    const first = String.fromCodePoint(text.codePointAt(index));
    const kind = category(first);
    let end = index + first.length;
    if (kind === 'word' || kind === 'number' || kind === 'spacing') {
      end = extend(text, end, kind);
    }
    const token = text.slice(index, end);
    yield {
      kind,
      text: token,
      name: kind === 'word' ? token : null,
      length: end - index,
    };
    index = end;
  }
}
