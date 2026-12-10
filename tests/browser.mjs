import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { readPublication } from '../assembly/publication.mjs';
import { serveWorkspace } from '../web/server.mjs';
import { checkReceipt } from '../review/receipt-check.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const runCommand = promisify(execFile);

async function browserPath() {
  const choices = [
    process.env.MAP_ATLAS_CHROMIUM,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  for (const filename of choices) {
    try {
      await access(filename);
      return filename;
    } catch {
      continue;
    }
  }
  throw new Error('set MAP_ATLAS_CHROMIUM to an installed Chrome or Edge executable');
}

async function until(read, label) {
  const deadline = Date.now() + 18000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) {
      return value;
    }
    await delay(100);
  }
  throw new Error('timed out waiting for ' + label);
}

class DevTools {
  constructor(socket) {
    this.socket = socket;
    this.next = 1;
    this.pending = new Map();
    socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      const reply = this.pending.get(msg.id);
      if (reply) {
        clearTimeout(reply.timer);
        this.pending.delete(msg.id);
        if (msg.error) {
          reply.reject(new Error(msg.error.message));
        } else {
          reply.resolve(msg.result);
        }
      }
    });
    socket.addEventListener('close', () => {
      for (const reply of this.pending.values()) {
        clearTimeout(reply.timer);
        reply.reject(new Error('DevTools WebSocket closed'));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('DevTools did not reply to ' + method));
      }, 5000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const reply = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (reply.exceptionDetails) {
      throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    }
    return reply.result.value;
  }

  close() {
    this.socket.close();
  }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevTools connection timed out')), 4000);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('DevTools connection failed'));
    }, { once: true });
  });
  return new DevTools(socket);
}

async function inspect(devtools, selector) {
  const expression = 'document.querySelector(' + JSON.stringify(selector) + ')?.textContent || ""';
  return devtools.evaluate(expression);
}

async function click(devtools, selector) {
  await devtools.evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
}

async function status(devtools, expected) {
  return until(async () => {
    const text = await inspect(devtools, '#status');
    if (text.includes(expected)) {
      return text;
    }
    const error = await devtools.evaluate('document.querySelector("#status")?.dataset.error');
    if (error === 'yes') {
      throw new Error('workbench reported: ' + text);
    }
    return null;
  }, expected);
}

async function openDevTools(profile, process) {
  const endpoint = await until(async () => {
    if (process.exitCode !== null) {
      throw new Error('Chromium exited with ' + process.exitCode);
    }
    try {
      const filename = path.join(profile, 'DevToolsActivePort');
      const port = (await readFile(filename, 'utf8')).split(/\r?\n/)[0];
      return /^\d+$/.test(port) ? 'http://127.0.0.1:' + port : null;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      return null;
    }
  }, 'Chromium DevTools');
  const targets = await (await fetch(endpoint + '/json/list')).json();
  const target = targets.find(item => item.type === 'page');
  assert.ok(target?.webSocketDebuggerUrl);
  const version = await (await fetch(endpoint + '/json/version')).json();
  return { version, devtools: await connect(target.webSocketDebuggerUrl) };
}

async function timings(devtools, workspace) {
  const file = '/' + workspace.manifest.file;
  const value = await devtools.evaluate('performance.getEntriesByType("resource").map(entry => ({'
    + 'name: entry.name, initiatorType: entry.initiatorType, startTime: entry.startTime,'
    + 'responseEnd: entry.responseEnd, duration: entry.duration,'
    + 'transferSize: entry.transferSize, decodedBodySize: entry.decodedBodySize }))');
  const chosen = value.filter(item => item.name.includes('/owned/') &&
    (item.name.endsWith(file) || item.name.endsWith(file + '.map')));
  assert.equal(chosen.length, 2);
  for (const item of chosen) {
    assert.ok(item.responseEnd >= item.startTime);
    assert.ok(item.decodedBodySize > 0);
    assert.ok(item.transferSize > 0);
  }
  assert.ok(chosen.find(item => item.name.endsWith('.map')).responseEnd
    <= chosen.find(item => item.name.endsWith(file)).startTime);
  return chosen;
}

async function probe(devtools, workspace, server, downloads) {
  await devtools.send('Page.enable');
  await devtools.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await devtools.send('Page.navigate', { url: server.origin });
  await until(() => devtools.evaluate('document.body?.dataset.ready === "true"'), 'workbench ready');

  await click(devtools, '#issue');
  const beforeCapture = await status(devtools, '签发被搁置');
  const waiting = await inspect(devtools, '#inspection');
  assert.match(waiting, /缺少该副本现场/);

  await click(devtools, '#capture');
  const captureStatus = await status(devtools, '已收录 3 条现场记录');
  const capture = await inspect(devtools, '#capture-info');
  assert.match(capture, /east-check · east/);
  assert.match(capture, /west-check · west/);
  assert.match(capture, /close-check · seal/);
  const capturedSites = await devtools.evaluate('Array.from(document.querySelectorAll("#capture-info details"), detail => ({'
    + 'label: detail.querySelector("summary").textContent,'
    + 'topFrame: Array.from(detail.querySelector("tbody tr").cells, cell => cell.textContent) }))');
  assert.equal(capturedSites.length, 3);
  const resources = await timings(devtools, workspace);

  await click(devtools, '#issue');
  const wrongCopy = await status(devtools, '签发被搁置');
  const wrongCopyView = await inspect(devtools, '#inspection');
  assert.match(wrongCopyView, /缺少该副本现场/);
  const blockedRows = await devtools.evaluate('Array.from(document.querySelectorAll("#inspection table tbody tr"))'
    + '.map(row => Array.from(row.cells).map(cell => cell.textContent))');
  const eastCopyRow = blockedRows.find(row => row[0] === 'east' && row[1] === '副本 1');
  assert.ok(eastCopyRow, 'the first east copy is listed separately');
  assert.equal(eastCopyRow.at(-1), '待采集');

  await devtools.evaluate('(() => { const windows = document.querySelector("#windows"); '
    + 'windows.value = "east-repeat"; windows.dispatchEvent(new Event("change")); })();');
  await status(devtools, '本选区可以签发。');
  await click(devtools, '#issue');
  await status(devtools, '已领取当前票号');
  await click(devtools, '#packet button');
  const names = await until(async () => {
    const files = await readdir(downloads);
    const approved = files.filter(filename => /^atlas-[a-f0-9]{12}\.json$/.test(filename));
    return approved.length ? approved : null;
  }, 'receipt download');
  const receiptPath = path.join(downloads, names[0]);
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  assert.equal(receipt.run, 'r1');
  assert.equal(receipt.excerpts.length, 1);
  assert.deepEqual(receipt.assignments.map(item => [item.region, item.copy]), [['east', 1]]);
  assert.deepEqual(receipt.witnesses.map(item => [item.region, item.copy]), [['east', 1]]);
  assert.equal(checkReceipt(workspace, receipt).valid, true);
  const cli = await runCommand(process.execPath, [
    'cli/main.mjs', 'check-receipt', '--receipt', receiptPath, '--json',
  ], { cwd: source, windowsHide: true });
  const offlineVerification = JSON.parse(cli.stdout);
  assert.equal(offlineVerification.valid, true);
  assert.equal(offlineVerification.receipt, receipt.id);

  await devtools.evaluate('(() => { const windows = document.querySelector("#windows"); '
    + 'windows.value = "cross-margin"; windows.dispatchEvent(new Event("change")); })();');
  await status(devtools, '交接待核对');
  await click(devtools, '#issue');
  const crossMargin = await status(devtools, '签发被搁置');
  const blockedInspection = await inspect(devtools, '#inspection');
  assert.match(blockedInspection, /没有映射锚点/);
  const counts = /已确认 (\d+) \/ (\d+) 个 UTF-16 单元/.exec(blockedInspection);
  assert.ok(counts);
  const crossMarginUnmappedUnits = Number(counts[2]) - Number(counts[1]);
  assert.equal(crossMarginUnmappedUnits, 26);
  const ticketCount = await devtools.evaluate('document.querySelectorAll("#history tbody tr").length');
  assert.equal(ticketCount, 1);

  return {
    scenarios: { beforeCapture, captureStatus, wrongCopy, crossMargin, ticketCount, crossMarginUnmappedUnits },
    capturedSites,
    resources,
    offlineVerification,
    receipt: {
      id: receipt.id,
      window: 'east-repeat',
      owners: receipt.assignments.map(item => item.owner),
      excerpts: receipt.excerpts.map(({ source, generatedStart, generatedEnd, start, end, copy }) =>
        ({ source, generatedStart, generatedEnd, start, end, copy })),
      witnesses: receipt.witnesses,
    },
  };
}

async function stop(child) {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit');
    child.kill();
    await exit;
  }
}

const executable = await browserPath();
const workspace = await readPublication(path.join(source, 'dist'));
const server = await serveWorkspace(workspace);
const root = await mkdtemp(path.join(source, '.atlas-test-'));
const profile = path.join(root, 'profile');
const downloads = path.join(root, 'downloads');
let child;
let devtools;
try {
  await mkdir(downloads);
  child = spawn(executable, [
    '--headless=new',
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--user-data-dir=' + profile,
    'about:blank',
  ], { windowsHide: true, stdio: 'ignore' });
  const session = await openDevTools(profile, child);
  devtools = session.devtools;
  const result = await probe(devtools, workspace, server, downloads);
  const evidence = {
    timestamp: new Date().toISOString(),
    browser: session.version.Browser,
    userAgent: session.version['User-Agent'],
    executable,
    build: workspace.id,
    origin: server.origin,
    ...result,
  };
  const contents = JSON.stringify(evidence, null, 2) + '\n';
  if (process.env.MAP_ATLAS_EVIDENCE) {
    await writeFile(path.resolve(process.env.MAP_ATLAS_EVIDENCE), contents);
  }
  process.stdout.write(contents);
} finally {
  devtools?.close();
  await stop(child);
  await server.close();
  await rm(root, { force: true, recursive: true, maxRetries: 8, retryDelay: 200 });
}
