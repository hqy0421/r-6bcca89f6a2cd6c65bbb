import assert from 'node:assert/strict';
import test from 'node:test';
import { ObservationLog } from '../diagnostics/observations.mjs';
import { ownFrames } from '../diagnostics/stack.mjs';
import { HandoffDesk } from '../review/handoff.mjs';
import { checkReceipt } from '../review/receipt-check.mjs';
import { serveWorkspace } from '../web/server.mjs';
import { event, fixture, fullReadings, readings, resource, selection } from './fixtures.mjs';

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
