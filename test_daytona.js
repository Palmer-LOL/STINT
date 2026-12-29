// Compare a delivered prefix against the offline replay. Run with a local
// replay.json.gz. The feed sees one serialized event at a time, never the file.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { RaceFeed } = require('./events.js');
const { daytonaEvents, daytonaSession } = require('./daytona.js');
const { Replay, countAt } = require('./engine.js');

const snapshot = JSON.parse(gunzipSync(readFileSync(__dirname + '/replay.json.gz')));
const source = daytonaEvents(snapshot);
const reference = new Replay(snapshot);
const feed = new RaceFeed(daytonaSession);
const totals = {};
let next = source.next();
let comparisons = 0;
let openStops = 0;
let handovers = 0;
function through(t) {
  while (!next.done && next.value.receivedAt <= t) {
    const e = JSON.parse(JSON.stringify(next.value));
    assert.equal(e.seq, feed.seq + 1);
    assert.equal(feed.ingest(e), true);
    totals[e.type] = (totals[e.type] ?? 0) + 1;
    if (e.type === 'pit.in' || e.type === 'driver.change') {
      const c = feed.replay.byNum.get(e.key.car);
      const s = feed.replay.sample(c, e.at);
      if (e.type === 'pit.in') {
        assert.equal(s.state, 'In pits');
        assert.deepEqual(s.pit.slice(1), [Infinity, s.who, null]);
        assert.equal(feed.replay.events(c, e.at, e.at, 'stops')[0].after, null);
        openStops++;
      } else {
        assert.equal(c.driverIds[s.who], e.data.driverId);
        assert.equal(s.stint, 0);
        handovers++;
      }
    }
    next = source.next();
  }
  feed.advanceTo(t);
  return feed.replay;
}

function compare(race, t) {
  const board = race.board(t);
  const expected = reference.board(t);
  assert.equal(board.flag, expected.flag);
  assert.deepEqual(board.wx, expected.wx);
  assert.equal(board.all.length, 60);
  assert.equal(race.yellowTime(0, t), reference.yellowTime(0, t));
  assert.equal(race.officialAt, t < reference.end ? Infinity : t);
  for (const a of board.all) {
    const c = a.c;
    const b = expected.ids.get(c.n);
    const context = '#' + c.n + ' at ' + t;
    for (const k of ['pos', 'overall', 'n', 'seen', 'state', 'driver', 'who', 'stint'])
      assert.equal(a[k], b[k], context + ' ' + k);
    assert.deepEqual(a.last, b.last, context);
    assert.equal(c.laps.length, a.n);
    assert.equal(c.pits.length, a.seen);
    assert.equal(c.out, b.state === 'Retired' ? b.c.out : null);
    assert.equal(c.finish, t < reference.end ? null : b.c.finish);
    if (a.state === 'In pits') {
      assert.equal(a.pit[1], Infinity);
      assert.equal(a.pit[3], null);
      assert.equal(a.stint, a.pit[0] - a.run[0], context);
    }
    const gap = race.gap(a, board.classes[c.cls][0]);
    assert.deepEqual(gap, reference.gap(b, expected.classes[c.cls][0]), context);
    const history = reference.traceClass(c.cls).get(c.n);
    assert.equal(gap?.laps ?? 0, history[countAt(history, t, 'at') - 1].down, context);
    comparisons++;
  }
}

const start = (14 * 60 + 10) * 60000 - reference.localStart;
const morning = (32 * 60 + 10) * 60000 - reference.localStart;
const amg = reference.byNum.get('75');
const overnight = reference.summary(amg, start, morning);
const pass = overnight.journey.recoveries.at(-1);
const times = new Set([pass.at, pass.confirmed - 1, pass.confirmed, morning, reference.end]);
for (let t = 0; t < reference.end; t += 60000) times.add(t);
assert.equal(pass.confirmed - pass.at, 393);
for (const t of [...times].sort((a, b) => a - b)) {
  const race = through(t);
  const car = race.byNum.get('75');
  if (t % 60000 === 0 || t === reference.end) compare(race, t);
  if (t === 0) {
    assert.equal(race.localStart, reference.localStart);
    assert.equal(race.checkered, Infinity);
    assert.equal(race.rc.length, 0);
    for (const c of race.cars) assert.equal(c.drivers.length, 1);
  }
  if (t === pass.at || t === pass.confirmed - 1 || t === pass.confirmed) {
    const gain = race.journey(car, pass.at - 1, t).recoveries[0];
    if (t < pass.confirmed) {
      assert.equal(gain.kind, 'unclear');
      assert.equal(gain.reason, 'pending');
      assert.equal(gain.sector, undefined);
    } else {
      assert.deepEqual(gain, pass);
      assert.deepEqual([gain.lap, gain.leader, gain.kind, gain.sector], [319, '4', 'track', 2]);
    }
  }
  if (t === morning) {
    const recap = race.summary(car, start, t);
    const j = recap.journey;
    assert.deepEqual([recap.prev.pos, recap.now.pos, j.worst.pos, j.best.pos], [2, 2, 13, 1]);
    assert.deepEqual(j.recoveries.map((e) => e.kind), ['wave', 'pit', 'pit', 'pit', 'track']);
    assert.deepEqual(j, overnight.journey);
    assert.deepEqual(recap.events, overnight.events);
  }
}
assert.ok(next.done);
assert.equal(comparisons, 60 * (Math.ceil(reference.end / 60000) + 1));
assert.equal(openStops, 1525);
assert.equal(handovers, 631);
assert.equal(totals.sector, 110255);
assert.equal(totals.lap, 36756);
const race = feed.replay;
assert.deepEqual(race.flags, reference.flags);
assert.deepEqual(race.weather, reference.weather);
assert.deepEqual(race.rc.map((e) => e.slice(0, 3)), reference.rc.filter(([t]) => t <= race.end));
let gains = 0;
for (const c of race.cars) {
  const original = reference.byNum.get(c.n);
  for (const k of ['cls', 'grid', 'model', 'team', 'drivers', 'pits', 'laps', 'out', 'finish', 'best'])
    assert.deepEqual(c[k], original[k], '#' + c.n + ' ' + k);
  const j = race.journey(c, 0, race.end);
  assert.deepEqual(j, reference.journey(original, 0, race.end));
  gains += j.recoveries.length;
}
assert.equal(gains, 312);
console.log('OK ·', feed.seq, 'events ·', comparisons, 'car comparisons including finish');
console.log('OK ·', openStops, 'open stops ·', handovers, 'handovers ·', gains, 'lap gains');
console.log('OK · #75 overnight timeline and exact 393 ms confirmation boundary');

// The browser's broadcast clock reads the same records without serialization.
// At every minute deliver another 30 seconds, then go back. Compare the
// resulting delayed dashboard with both forward-only projections above.
const { BroadcastSession } = require('./broadcast.js');
const log = Array.from(daytonaEvents(snapshot));
const delayed = new BroadcastSession(daytonaSession, log, reference.end, {
  source: 30000, delay: 30000,
});
const forwardChecks = comparisons;
for (let t = 0; t < reference.end; t += 60000) {
  const future = Math.min(t + 30000, reference.end);
  delayed.advance(future - delayed.time);
  delayed.seek(t);
  assert.equal(delayed.time, t);
  compare(delayed.race, t);
}
delayed.seek(delayed.limit);
delayed.advance(reference.end - delayed.time);
assert.equal(delayed.finished, true);
compare(delayed.race, reference.end);
assert.equal(comparisons - forwardChecks, forwardChecks);
for (const c of delayed.race.cars) {
  const original = race.byNum.get(c.n);
  for (const field of ['drivers', 'handovers', 'runs', 'pits', 'laps', 'out', 'finish', 'journal'])
    assert.deepEqual(c[field], original[field], '#' + c.n + ' ' + field);
}
for (const field of ['weather', 'rc', 'flags', 'yellows'])
  assert.deepEqual(delayed.race[field], race[field]);
// A long rewind needs a new event projection. Check that no later facts remain.
delayed.seek(morning);
const fresh = new BroadcastSession(daytonaSession, log, reference.end, { source: morning });
for (const field of ['cars', 'weather', 'rc', 'flags', 'yellows'])
  assert.deepEqual(delayed.race[field], fresh.race[field], field);
console.log('OK ·', forwardChecks, 'delayed car comparisons after rewinds · full history and fresh restart');
