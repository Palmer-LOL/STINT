// The source and the viewer have separate lifetimes and clocks.
const assert = require('node:assert/strict');
const { demoRace } = require('./demo.js');
const { daytonaEvents } = require('./daytona.js');
const { BroadcastSession } = require('./broadcast.js');
const { AwayFeed } = require('./away.js');
const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');

const hour = 3600000, start = 11 * hour + 24 * 60000;
const wall = Date.UTC(2026, 11, 29), delay = 30000;
function check(data, demo) {
  const id = data.info.id, log = Array.from(daytonaEvents(data)), end = data.end;
  const open = state => new BroadcastSession(id, log, end, state);
  const begin = () => {
    const b = open({ delay, source: start + delay });
    const current = b.race.board(start).ids.get('75');
    b.follow('75', demo ? current.c.driverIds[current.who] : null);
    return b;
  };
  function close() {
    const b = begin();
    return JSON.stringify({ state: b.state(), anchor: AwayFeed.leave(id, b, log, 900, wall) });
  }
  const saved = close();
  assert.ok(saved.length < 1500 && !saved.includes('packets'));
  const { anchor, state } = JSON.parse(saved);
  const source = new AwayFeed(id, log, end, anchor);
  // No viewer exists while simulated deliveries accumulate.
  assert.equal(source.through(wall + 16000), start + 4 * hour);
  const now = wall + 32000;
  const batch = source.batch(now);
  assert.equal(batch.through, start + 8 * hour);
  assert.ok(batch.packets.every(p => p.event.receivedAt <= batch.through));
  assert.ok(log[batch.to].receivedAt > batch.through);
  assert.equal(source.through(wall + 9999999), end);
  assert.throws(() => source.batch(wall - 1), /clock/);
  assert.throws(() => new AwayFeed('other', log, end, anchor));
  assert.throws(() => new AwayFeed(id, log, end, { ...anchor, rate: -1 }));
  const b = open(state);
  const before = b.state();
  assert.equal(b.time, start);
  if (demo) {
    const partial = log.slice();
    partial.splice(anchor.offset + 50, 1);
    assert.throws(() => new AwayFeed(id, partial, end, anchor), /History/);
    assert.equal(batch.to - b.offset, 57928);
    const gap = { ...batch, packets: batch.packets.slice() };
    gap.packets.splice(12345, 1);
    assert.throws(() => source.resume(b, now, gap), /Missing/);
    assert.throws(() => source.resume(b, now, { ...batch, to: batch.to - 1 }), /boundary/);
    assert.throws(() => source.resume(b, now - 1, batch), /boundary/);
    assert.deepEqual(b.state(), before);
  }
  const { viewer, recap } = source.resume(b, now, batch);
  const reference = begin();
  for (let i = 0; i < 480; i++) reference.advance(60000);
  assert.equal(viewer.time, start + 8 * hour);
  assert.equal(viewer.source - viewer.time, delay);
  assert.equal(viewer.noticeCount, 0);
  assert.equal(viewer.offset, reference.offset);
  assert.deepEqual(viewer.race.cars, reference.race.cars);
  assert.deepEqual(viewer.race.summary(viewer.race.byNum.get('75'), start, viewer.time),
    reference.race.summary(reference.race.byNum.get('75'), start, reference.time));
  const expected = reference.state().watch.pending;
  assert.deepEqual(recap.visits, expected);
  if (demo) {
    assert.equal(expected.length, 4);
    assert.equal(viewer.race.byNum.get('75').handovers.filter(s => s.at > start).length, 7);
    // An alert already on screen at departure stays in the queue. Only
    // the subsequent notices go into the recap.
    const waiting = begin();
    waiting.advance(90 * 60000);
    const pending = waiting.notice;
    assert.ok(pending);
    const next = new AwayFeed(id, log, end, AwayFeed.leave(id, waiting, log, 1, wall));
    const later = next.resume(open(waiting.state()), wall + 8 * hour - (waiting.time - start));
    assert.equal(later.viewer.noticeCount, 1);
    assert.deepEqual(later.viewer.notice, pending);
    assert.deepEqual(later.recap.visits, expected.slice(1));
  }
  while (reference.notice) reference.dismiss();
  assert.ok(viewer.checkpoint() === reference.checkpoint());
  assert.deepEqual(b.state(), before);
  const reload = open(viewer.state());
  reload.seek(start);
  reload.advance(8 * hour);
  assert.equal(reload.noticeCount, 0);
  console.log('PASS', id, batch.to - b.offset, 'deliveries,', expected.length,
    'alerts summarized, all', viewer.race.cars.length, 'car histories and #75 recap match');
}
check(demoRace(), true);
for (const path of process.argv.slice(2)) check(JSON.parse(gunzipSync(readFileSync(path))), false);
