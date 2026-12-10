function integerField(input) {
  const value = input.valueAsNumber;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error('行、列从 1 起算');
  }
  return value - 1;
}

export class SelectionEditor {
  constructor(root, text) {
    this.root = root;
    this.text = text;
    this.area = root.querySelector('#bundle');
    this.area.value = text;
    this.fields = {
      startLine: root.querySelector('#start-line'),
      startColumn: root.querySelector('#start-column'),
      endLine: root.querySelector('#end-line'),
      endColumn: root.querySelector('#end-column'),
    };
    this.lines = text.split('\n');
    this.starts = [];
    let offset = 0;
    for (const line of this.lines) {
      this.starts.push(offset);
      offset += line.length + 1;
    }
  }

  offset(point) {
    const line = this.lines[point.line];
    if (line === undefined || point.column < 0 || point.column > line.length) {
      throw new Error('选区超出生成文件');
    }
    return this.starts[point.line] + point.column;
  }

  point(offset) {
    const index = this.starts.findLastIndex(start => start <= offset);
    return {
      line: index,
      column: offset - this.starts[index],
    };
  }

  get() {
    const start = {
      line: integerField(this.fields.startLine),
      column: integerField(this.fields.startColumn),
    };
    const end = {
      line: integerField(this.fields.endLine),
      column: integerField(this.fields.endColumn),
    };
    if (this.offset(end) <= this.offset(start)) {
      throw new Error('终点须在起点之后');
    }
    return { start, end };
  }

  set(start, end) {
    const first = this.offset(start);
    const last = this.offset(end);
    this.fields.startLine.value = start.line + 1;
    this.fields.startColumn.value = start.column + 1;
    this.fields.endLine.value = end.line + 1;
    this.fields.endColumn.value = end.column + 1;
    this.area.setSelectionRange(first, last);
  }

  fromText() {
    const { selectionStart, selectionEnd } = this.area;
    if (selectionStart === selectionEnd) {
      throw new Error('请先在脚本中选取一段文字');
    }
    this.set(this.point(selectionStart), this.point(selectionEnd));
  }

  showInText() {
    const { start, end } = this.get();
    this.set(start, end);
    this.area.focus();
  }
}
