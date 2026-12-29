// Compare the offline reader, simulator and delayed broadcast for each import.
// Usage: node test_sessions.js dist/*.json.gz
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { daytonaEvents, sessionId } = require('./daytona.js');
const { Replay } = require('./engine.js');
const { BroadcastSession } = require('./broadcast.js');
const { RaceFeed } = require('./events.js');
const sessions = new Set();
const paths = process.argv.slice(2);
assert.ok(paths.length, 'Provide at least one snapshot');
let samples = 0;
for (const path of paths) {
  const data = JSON.parse(gunzipSync(readFileSync(path)));
  const id = sessionId(data);
  assert.ok(!sessions.has(id), 'Shared session ID');
  sessions.add(id);
  const reference = new Replay(data);
  const log = Array.from(daytonaEvents(data));
  const viewer = new BroadcastSession(id, log, data.end, { source: 30000, delay: 30000 });
  const feed = new RaceFeed(id);
  let i = 0;
  const times = new Set([0, data.end - 1, data.end, ...data.flags.map(([at]) => at)]);
  for (let t = 0; t < data.end; t += 60000) times.add(t);
  for (const at of [...times].sort((a, b) => a - b)) {
    while (i < log.length && log[i].receivedAt <= at) {
      const record = log[i++];
      assert.equal(record.seq, i);
      assert.equal(record.session, id);
      assert.ok(feed.ingest(JSON.parse(JSON.stringify(record))));
    }
    feed.advanceTo(at);
    viewer.advance(at - viewer.time);
    assert.equal(viewer.time, at);
    assert.equal(viewer.offset, i);
    const expected = reference.board(at);
    for (const race of [feed.replay, viewer.race]) {
      const board = race.board(at);
      assert.equal(board.flag, expected.flag);
      assert.deepEqual(board.wx, expected.wx);
      assert.equal(board.all.length, data.cars.length);
      assert.equal(race.practice, data.practice);
      assert.equal(race.officialAt, at < data.end ? Infinity : at);
      for (let j = 0; j < board.all.length; j++) {
        const a = board.all[j], b = expected.all[j];
        const ctx = id + ' #' + b.c.n + ' at ' + at;
        assert.equal(a.c.n, b.c.n, ctx);
        for (const k of ['pos', 'overall', 'n', 'driver', 'state', 'stint', 'seen', 'bestMs'])
          assert.equal(a[k], b[k], ctx + ' ' + k);
        assert.equal(a.c.laps.length, a.n, ctx);
        assert.equal(a.c.pits.length, a.seen, ctx);
        assert.equal(a.c.finish, at < data.end ? null : b.c.finish, ctx);
        assert.equal(a.c.status, at < data.end ? null : b.c.status ?? null, ctx);
        assert.equal(a.c.adjustment, at < data.end ? null : b.c.adjustment ?? null, ctx);
        assert.deepEqual(a.last, b.last, ctx);
        if (at < data.end && a.state === 'In pits') assert.equal(a.pit[1], Infinity);
        samples++;
      }
    }
  }
  assert.equal(log.length, i);
  const restored = RaceFeed.restore(id, JSON.parse(JSON.stringify(feed.snapshot())));
  let changes = 0;
  for (const original of reference.cars) {
    changes += original.pits.filter(([, out, from, to]) => Number.isFinite(out) && from !== to).length;
    for (const race of [feed.replay, viewer.race, restored.replay]) {
      const c = race.byNum.get(original.n);
      for (const key of ['laps', 'pits', 'drivers', 'finish', 'best'])
        assert.deepEqual(c[key], original[key], id + ' #' + c.n + ' ' + key);
      assert.deepEqual(race.events(c, 0, data.end), reference.events(original, 0, data.end));
      if (!race.practice) race.summary(c, 0, race.end);
    }
  }
  assert.equal(log.filter((e) => e.type === 'driver.change').length, changes);
  assert.equal(restored.replay.practice, data.practice);
  viewer.seek(Math.max(0, data.end - 120000));
  assert.equal(viewer.race.officialAt, Infinity);
  viewer.seek(data.end);
  assert.deepEqual(viewer.race.board(data.end).all.map((x) => x.c.n),
    data.cars.slice().sort((a,b) => a.finish - b.finish).map((c) => c.n));
  console.log('PASS', id, log.length, 'events,', changes, 'confirmed changes');
}
console.log('PASS', sessions.size, 'sessions,', samples, 'car comparisons');
