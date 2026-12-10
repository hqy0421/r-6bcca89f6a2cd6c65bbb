import assert from 'node:assert/strict';
import test from 'node:test';
import { ObservationLog } from '../diagnostics/observations.mjs';
import { ownFrames } from '../diagnostics/stack.mjs';
import { HandoffDesk } from '../review/handoff.mjs';
import { checkReceipt } from '../review/receipt-check.mjs';
import { serveWorkspace } from '../web/server.mjs';
import { event, fixture, fullReadings, readings, repeatedReadings, resource, selection } from './fixtures.mjs';

test('stack collection uses only exact script locations and follows Chromium coordinates', async () => {
  const workspace = await fixture();
  const input = event(workspace, 'east-repeat', 'east-check');
  assert.equal(ownFrames(input.stack, resource + '.map').length, 0);
  const frames = ownFrames(input.stack, resource);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].position.column, 1);
  const log = new ObservationLog(workspace, resource);
  const run = log.collect(readings(workspace, [input]));
  assert.equal(run.events[0].primary.source, 'survey/east.js');
  assert.equal(run.events[0].reason, null);
});

test('run collection is transactional and distinguishes a label in the wrong region', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const record = fullReadings(workspace);
  assert.throws(() => log.collect({ ...record, finished: 4 }), /outside capture/);
  const run = log.collect(readings(workspace, [event(workspace, 'west-copy', 'east-check')]));
  assert.equal(run.id, 'r1');
  assert.equal(run.events[0].reason, 'site-region');
  assert.equal(log.summary()[0].accepted, 0);
});

test('coverage hole blocks a handoff despite accepted evidence on both sides', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const run = log.collect(fullReadings(workspace));
  const desk = new HandoffDesk(workspace, log);
  const output = desk.issue(selection(workspace, 'cross-margin'), run.id);
  assert.equal(output.receipt, null);
  assert.equal(output.decision.issues[0].reason, 'unmapped');
  assert.equal(output.decision.assignments.length, 2);
  assert.equal(desk.inventory().length, 0);
});

test('one of two responsible regions missing observations blocks issue', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const east = event(workspace, 'east-copy', 'east-check');
  const run = log.collect(readings(workspace, [east]));
  const desk = new HandoffDesk(workspace, log);
  const output = desk.issue(selection(workspace, 'transect'), run.id);
  assert.equal(output.receipt, null);
  assert.deepEqual(output.decision.issues.map(item => item.region), ['west']);
});

test('a witness captured against another copy cannot release the selected copy', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const run = log.collect(repeatedReadings(workspace));
  const desk = new HandoffDesk(workspace, log);
  const output = desk.issue(selection(workspace, 'transect'), run.id);
  assert.equal(output.receipt, null);
  const east = output.decision.assignments.find(item => item.region === 'east');
  assert.equal(east.copy, 0);
  assert.deepEqual(east.evidence, []);
  assert.deepEqual(
    output.decision.issues.filter(item => item.reason === 'missing-witness'),
    [{ type: 'diagnostic', reason: 'missing-witness', region: 'east', owner: 'terrain', copy: 0 }],
  );
});

test('the same-copy witness keeps its force even when it sits just outside the selection', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const east = event(workspace, 'east-copy', 'east-check');
  const run = log.collect(readings(workspace, [east]));
  const desk = new HandoffDesk(workspace, log);
  const piece = workspace.manifest.pieces.find(item => item.id === 'east-copy');
  const narrow = {
    build: workspace.id,
    start: piece.start,
    end: workspace.trace.grid.position(piece.from + 1),
  };
  const output = desk.evaluate(narrow, run.id);
  assert.equal(output.allowed, true);
  assert.equal(output.assignments.length, 1);
  assert.equal(output.assignments[0].copy, 0);
  assert.deepEqual(output.assignments[0].evidence, [run.events[0].id]);
});

test('a selection spanning two adjacent copies requires a witness for each copy', async () => {
  const { createWorkspace } = await import('../assembly/workspace.mjs');
  const sourceText = "globalThis.atlasTwin = function twin() {\n  return 'twin';\n};\n";
  const adjacent = createWorkspace({
    label: '相接副本',
    file: 'twin.js',
    sourceFiles: ['twin.js'],
    regions: [{
      id: 'twin',
      title: '双生读数',
      owner: 'terrain',
      source: 'twin.js',
      start: { line: 0, column: 0 },
      end: { line: 3, column: 0 },
    }],
    sites: [{ label: 'twin-check', region: 'twin' }],
    steps: [
      { id: 'first-copy', kind: 'copy', source: 'twin.js' },
      { id: 'second-copy', kind: 'copy', source: 'twin.js' },
      {
        id: 'launch',
        kind: 'literal',
        text: "\nglobalThis.mapAtlasRun = function () { return atlasTwin(); };\n",
      },
    ],
    windows: [{ id: 'pair', title: '双副本', first: 'first-copy', last: 'second-copy' }],
  }, [{ name: 'twin.js', text: sourceText }]);
  const copies = adjacent.occurrences.list('twin');
  assert.equal(copies.length, 2);
  assert.ok(copies[1].from <= copies[0].until + 1, 'the two copies sit back to back');
  const log = new ObservationLog(adjacent, resource);
  const desk = new HandoffDesk(adjacent, log);
  const bounds = selection(adjacent, 'pair');

  function stackAt(piece) {
    const observed = adjacent.trace.grid.position(piece.from + 1);
    return 'Error: twin point\n    at survey (' + resource + ':'
      + (observed.line + 1) + ':' + (observed.column + 1) + ')\n';
  }
  const pieces = adjacent.manifest.pieces;
  const onlySecond = log.collect(readings(adjacent, [{
    label: 'twin-check',
    at: 4,
    stack: stackAt(pieces.find(piece => piece.id === 'second-copy')),
  }]));
  const blocked = desk.issue(bounds, onlySecond.id);
  assert.equal(blocked.receipt, null);
  assert.deepEqual(blocked.decision.assignments.map(item => item.copy), [0, 1]);
  assert.deepEqual(
    blocked.decision.issues.map(item => item.reason),
    ['missing-witness'],
  );
  assert.equal(blocked.decision.issues[0].copy, 0);

  const both = log.collect(readings(adjacent, [
    { label: 'twin-check', at: 4, stack: stackAt(pieces.find(piece => piece.id === 'first-copy')) },
    { label: 'twin-check', at: 5, stack: stackAt(pieces.find(piece => piece.id === 'second-copy')) },
  ]));
  const issued = desk.issue(bounds, both.id);
  assert.notEqual(issued.receipt, null);
  assert.deepEqual(issued.receipt.assignments.map(item => item.copy), [0, 1]);
  assert.ok(issued.receipt.assignments.every(item => item.evidence.length === 1));
  assert.deepEqual(
    issued.receipt.witnesses.map(item => [item.region, item.copy]),
    [['twin', 0], ['twin', 1]],
  );
  assert.equal(checkReceipt(adjacent, issued.receipt).valid, true);
});

test('a receipt ties every witness and excerpt to the copy it actually observed', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const run = log.collect(fullReadings(workspace));
  const desk = new HandoffDesk(workspace, log);
  const { receipt } = desk.issue(selection(workspace, 'transect'), run.id);
  assert.equal(checkReceipt(workspace, receipt).valid, true);
  assert.deepEqual(receipt.excerpts.map(item => [item.region, item.copy]), [['east', 0], ['west', 0]]);
  assert.deepEqual(receipt.witnesses.map(item => [item.region, item.copy]), [['east', 0], ['west', 0]]);
  const reassigned = structuredClone(receipt);
  reassigned.witnesses[0].copy = 1;
  reassigned.id = 'forged';
  const result = checkReceipt(workspace, reassigned);
  assert.equal(result.valid, false);
  assert.ok(result.issues.some(item => item.code === 'receipt-witness-copy-mismatch'));
  const moved = structuredClone(receipt);
  moved.assignments[0].copy = 1;
  moved.id = 'forged';
  const movedResult = checkReceipt(workspace, moved);
  assert.equal(movedResult.valid, false);
  assert.ok(movedResult.issues.some(item => item.code === 'receipt-assignment-mismatch'));
});

test('issuance verifies the entire selected range, freezes excerpts and reuses identical tickets', async () => {
  const workspace = await fixture();
  const log = new ObservationLog(workspace, resource);
  const run = log.collect(fullReadings(workspace));
  const desk = new HandoffDesk(workspace, log);
  const bounds = selection(workspace, 'transect');
  const first = desk.issue(bounds, run.id).receipt;
  assert.equal(first.excerpts.length, 2);
  assert.deepEqual(first.assignments.map(item => item.owner), ['terrain', 'hydro']);
  assert.equal(checkReceipt(workspace, first).valid, true);
  first.excerpts[0].text = 'local note';
  assert.equal(checkReceipt(workspace, first).valid, false);
  const second = desk.issue(bounds, run.id).receipt;
  assert.equal(first.id, second.id);
  assert.notEqual(second.excerpts[0].text, first.excerpts[0].text);
  assert.deepEqual(desk.pickup(first.id), second);
  assert.equal(desk.inventory().length, 1);
});

test('normal loopback API permits a capture and ticket only in its notebook', async () => {
  const workspace = await fixture();
  const server = await serveWorkspace(workspace);
  async function post(op, input = {}, id) {
    return fetch(server.origin + '/api/' + op, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(id ? { 'X-Atlas-Session': id } : {}) },
      body: JSON.stringify(input),
    });
  }
  try {
    const one = await (await post('open')).json();
    const two = await (await post('open')).json();
    const servedMap = await fetch(one.mapResource);
    assert.equal((await servedMap.json()).version, 3);
    const capture = await post('collect', fullReadings(workspace, one.resource), one.session);
    assert.equal(capture.status, 200);
    const { id: run } = await capture.json();
    const issued = await post('issue', { ...selection(workspace, 'transect'), run }, one.session);
    assert.equal(issued.status, 200);
    const { receipt } = await issued.json();
    assert.equal((await post('pickup', { id: receipt.id }, two.session)).status, 400);
    assert.equal((await post('pickup', { id: receipt.id }, one.session)).status, 200);
  } finally {
    await server.close();
  }
});
