export function integer(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(label + ' must be an integer >= ' + minimum);
  }
  return value;
}

export function point(line, column) {
  return {
    line: integer(line, 'line'),
    column: integer(column, 'column'),
  };
}

export function comparePoints(left, right) {
  if (left.line === right.line) {
    return left.column - right.column;
  }
  return left.line - right.line;
}

export function readPoint(value, label = 'position') {
  if (!value || typeof value !== 'object') {
    throw new TypeError(label + ' needs a line and column');
  }
  return point(value.line, value.column);
}

export function pointLabel(value) {
  return String(value.line + 1) + ':' + String(value.column + 1);
}

export class TextGrid {
  constructor(text, name = 'document') {
    if (typeof text !== 'string') {
      throw new TypeError(name + ' must contain text');
    }
    this.name = name;
    this.text = text;
    this.lines = text.split('\n');
    this.starts = [];
    let cursor = 0;
    for (const line of this.lines) {
      this.starts.push(cursor);
      cursor += line.length + 1;
    }
  }

  line(number) {
    integer(number, this.name + ' line');
    if (number >= this.lines.length) {
      throw new RangeError(this.name + ' has no line ' + (number + 1));
    }
    return this.lines[number];
  }

  offset(value) {
    const position = readPoint(value);
    const row = this.line(position.line);
    if (position.column > row.length) {
      throw new RangeError(this.name + ' column outside line at ' + pointLabel(position));
    }
    return this.starts[position.line] + position.column;
  }

  position(offset) {
    integer(offset, this.name + ' offset');
    if (offset > this.text.length) {
      throw new RangeError(this.name + ' offset outside document');
    }
    let low = 0;
    let high = this.starts.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      if (this.starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return point(low, offset - this.starts[low]);
  }

  interval(start, end, allowEmpty = false) {
    const from = this.offset(start);
    const until = this.offset(end);
    if (until < from || (!allowEmpty && from === until)) {
      throw new RangeError(this.name + ' requires an ordered, nonempty range');
    }
    return {
      start: this.position(from),
      end: this.position(until),
      from,
      until,
      length: until - from,
    };
  }

  slice(start, end) {
    const range = this.interval(start, end, true);
    return this.text.slice(range.from, range.until);
  }

  *rows(start, end) {
    const range = this.interval(start, end);
    for (let index = start.line; index <= end.line; index += 1) {
      const begin = index === start.line ? start.column : 0;
      const limit = index === end.line ? end.column : this.lines[index].length;
      if (begin < limit) {
        yield {
          line: index,
          start: begin,
          end: limit,
          text: this.lines[index].slice(begin, limit),
          offset: this.starts[index] + begin,
          newline: false,
        };
      }
      const newline = this.starts[index] + this.lines[index].length;
      if (newline >= range.from && newline < range.until) {
        yield {
          line: index,
          start: this.lines[index].length,
          end: this.lines[index].length + 1,
          text: '\n',
          offset: newline,
          newline: true,
        };
      }
    }
  }

  context(position, radius = 1) {
    this.offset(position);
    integer(radius, 'context radius');
    const result = [];
    const first = Math.max(0, position.line - radius);
    const last = Math.min(this.lines.length - 1, position.line + radius);
    for (let index = first; index <= last; index += 1) {
      result.push({
        line: index,
        text: this.lines[index],
        current: index === position.line,
      });
    }
    return result;
  }
}
