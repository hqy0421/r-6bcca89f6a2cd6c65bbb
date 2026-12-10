import { Rehearsal } from './capture.mjs';
import { SelectionEditor } from './selection.mjs';
import {
  options,
  paintBuild,
  paintCapture,
  paintContext,
  paintHistory,
  paintInspection,
  paintPacket,
  paintRegion,
} from './render.mjs';

const element = id => document.getElementById(id);

class Notebook {
  constructor() {
    this.session = null;
    this.workspace = null;
    this.run = null;
    this.busy = false;
  }

  async request(operation, data = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.session) {
      headers['X-Atlas-Session'] = this.session;
    }
    const response = await fetch('/api/' + operation, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    const value = await response.json();
    if (!response.ok) {
      throw new Error(value.error || '本地请求失败');
    }
    return value;
  }

  message(text, error = false) {
    const status = element('status');
    status.textContent = text;
    status.dataset.error = error ? 'yes' : 'no';
  }

  async perform(action) {
    if (this.busy) {
      return;
    }
    this.busy = true;
    const controls = Array.from(document.querySelectorAll('button, select, input'));
    controls.forEach(control => { control.disabled = true; });
    try {
      await action();
    } catch (error) {
      this.message(error.message, true);
    } finally {
      this.busy = false;
      controls.forEach(control => { control.disabled = false; });
    }
  }

  bind(id, type, action) {
    element(id).addEventListener(type, () => this.perform(action));
  }

  input() {
    return {
      ...this.editor.get(),
      build: this.workspace.build,
      run: this.run,
    };
  }

  async inspect() {
    const result = await this.request('inspect', this.input());
    paintInspection(element('inspection'), result);
    paintContext(element('context'), result.context);
    this.message(result.decision.allowed ? '本选区可以签发。' : '交接待核对，见选区处理项。');
    return result;
  }

  async useWindow() {
    const id = element('windows').value;
    const selection = this.workspace.windows.find(window => window.id === id);
    this.editor.set(selection.start, selection.end);
    return this.inspect();
  }

  async showRegion() {
    const value = await this.request('region', { id: element('regions').value });
    paintRegion(element('region-info'), value, (start, end) => this.perform(async () => {
      this.editor.set(start, end);
      await this.inspect();
    }));
  }

  async focus(position) {
    const result = await this.request('context', { position });
    paintContext(element('context'), result);
    this.message('已定位现场对应的源码。');
  }

  presentRun(run) {
    paintCapture(element('capture-info'), run, position => this.perform(() => this.focus(position)));
  }

  async capture() {
    const capture = await this.rehearsal.record();
    const run = await this.request('collect', capture.batch);
    this.run = run.id;
    await this.refreshHistory();
    this.presentRun(run);
    await this.inspect();
    this.message(run.id + ' 已收录 ' + run.events.length + ' 条现场记录。');
  }

  async chooseRun() {
    this.run = element('runs').value || null;
    if (this.run) {
      this.presentRun(await this.request('run', { id: this.run }));
    } else {
      element('capture-info').replaceChildren();
    }
    await this.inspect();
  }

  async issue() {
    const result = await this.request('issue', this.input());
    if (!result.receipt) {
      await this.inspect();
      this.message('签发被搁置，待处理项列在选区下方。');
      return;
    }
    await this.refreshHistory();
    await this.pickup(result.receipt.id);
  }

  async pickup(id) {
    const packet = await this.request('pickup', { id });
    paintPacket(element('packet'), packet);
    this.message('已领取当前票号的源码摘录和现场证据。');
  }

  async refreshHistory() {
    const state = await this.request('status');
    const choices = [{ id: '', total: 0 }, ...state.captures];
    options(element('runs'), choices, run => run.id, run =>
      run.id ? run.id + ' · ' + run.accepted + '/' + run.total : '无现场');
    element('runs').value = this.run ?? '';
    paintHistory(element('history'), state, id => this.perform(() => this.pickup(id)));
  }

  async open() {
    this.workspace = await this.request('open');
    this.session = this.workspace.session;
    this.editor = new SelectionEditor(document, this.workspace.text);
    this.rehearsal = new Rehearsal(this.workspace);
    element('title').textContent = this.workspace.title;
    element('build-id').textContent = this.workspace.build.slice(0, 12);
    options(element('windows'), this.workspace.windows, item => item.id, item => item.title);
    options(element('regions'), this.workspace.regions, item => item.id, item => item.title);
    paintBuild(element('layout'), this.workspace);
    this.bind('windows', 'change', () => this.useWindow());
    this.bind('regions', 'change', () => this.showRegion());
    this.bind('runs', 'change', () => this.chooseRun());
    this.bind('capture', 'click', () => this.capture());
    this.bind('inspect', 'click', () => this.inspect());
    this.bind('issue', 'click', () => this.issue());
    this.bind('read-text', 'click', async () => {
      this.editor.fromText();
      await this.inspect();
    });
    this.bind('show-text', 'click', () => this.editor.showInText());
    await this.showRegion();
    await this.refreshHistory();
    await this.useWindow();
    document.body.dataset.ready = 'true';
  }
}

const notebook = new Notebook();
notebook.perform(() => notebook.open());
