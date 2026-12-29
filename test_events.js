// Contract tests with synthetic data. No snapshot, network or packages required.
const assert = require('node:assert/strict');
const { RaceFeed, readEvent } = require('./events.js');

const session = 'test-1';
const event = (seq, type, key, data, at = 0, receivedAt = at, rev = 1) =>
  ({ v: 1, session, seq, type, key, data, at, receivedAt, rev });
const entry = (seq, car, grid) => event(seq, 'entry', { car }, {
  class: 'T', grid, team: 'Test', model: 'Test', driverId: 'first-' + car, driver: 'Alex',
});
const green = event(1, 'flag', { id: 'start' }, { state: 'green' });
const car = '04';
const visit = { car, visit: 'v1' };
const lap = { car, lap: 1 };
const split = { ...lap, sector: 1 };
const crossing = { lapMs: 1000, inPit: false };
const driver = { driverId: 'second', driver: 'Alex' }; // same name, different driver
const sample = (feed, n = car) => feed.replay.board(feed.replay.end).ids.get(n);
function start() {
  const feed = new RaceFeed(session);
  feed.ingest(green);
  feed.ingest(entry(2, car, 1));
  feed.ingest(entry(3, '4', 2));
  return feed;
}

for (const bad of [
  { ...green, v: 2 }, { ...green, seq: 0 }, { ...green, rev: 0 }, { ...green, type: 'bogus' },
  { ...green, at: 10 }, { ...green, at: -1 }, { ...green, receivedAt: 1.5 },
  { ...green, data: { state: '???' } }, { ...green, extra: 1 },
  entry(4, 4, 1), entry(4, '', 1), entry(4, ' 04', 1),
  event(4, 'lap', { ...lap, lap: 0 }, crossing),
  event(4, 'lap', lap, { ...crossing, driverId: 'd' }),
  event(4, 'session', {}, { localStartMs: 0, scoring: 'points' }),
  event(4, 'classification', {}, { results: [{ car, position: 1, bestMs: null, status: 'unknown' }] }),
  event(4, 'sector', { ...split, sector: 4 }, { splitMs: 5 }),
  event(4, 'pit.in', visit, { exit: 10 }), event(4, 'pit.out', { car }, {}),
  event(4, 'control', { id: 'x' }, { text: 'Note', cars: [4], phase: null }),
  event(4, 'classification', {}, { results: [
    { car, position: 1, bestMs: null }, { car: '4', position: 1, bestMs: null },
  ] }),
]) assert.throws(() => readEvent(bad), TypeError);

// A lap card establishes a practice driver without creating a pit handover.
// A correction or rewind must also remove names learned from withdrawn laps.
{
  const f = new RaceFeed(session, 20);
  f.ingest(event(1, 'session', {}, { localStartMs: 0, scoring: 'best-lap' }));
  f.ingest(entry(2, car, 1));
  f.ingest(entry(3, '4', 2));
  f.ingest(event(4, 'lap', { car: '4', lap: 1 }, { ...crossing, lapMs: 850 }, 850));
  f.ingest(event(5, 'lap', lap, { ...crossing, driverId: 'd', driver: 'Drew' }, 1000));
  f.ingest(event(6, 'lap', { ...lap, lap: 2 }, { ...crossing, lapMs: 900 }, 1900));
  assert.equal(sample(f).pos, 2);
  assert.equal(sample(f).bestMs, 900);
  assert.equal(sample(f).c.handovers.length, 0);
  f.ingest(event(7, 'lap', lap, { ...crossing, driverId: 'x', driver: 'Chris' }, 1000, 2000, 2));
  assert.deepEqual(sample(f).c.drivers, ['Alex', 'Chris']);
  f.ingest(event(8, 'classification', {}, { results: [
    { car, position: 1, bestMs: 900 }, { car: '4', position: 2, bestMs: null },
  ] }, 2100));
  assert.equal(sample(f).pos, 1);
  assert.equal(sample(f, '4').bestMs, null);
  assert.ok(f.rewindTo(950));
  assert.deepEqual(sample(f).c.drivers, ['Alex']);
  assert.equal(sample(f).n, 0);
  assert.equal(sample(f, '4').bestMs, 850);
}
// A result penalty changes the final gap, never the timing-line crossing.
{
  const f = start();
  f.ingest(event(4, 'lap', lap, crossing, 1000));
  f.ingest(event(5, 'lap', { car: '4', lap: 1 }, { ...crossing, lapMs: 1100 }, 1100));
  f.ingest(event(6, 'classification', {}, { results: [
    { car, position: 2, bestMs: 1000, adjustmentMs: 500 },
    { car: '4', position: 1, bestMs: 1100 },
  ] }, 1200));
  const race = f.replay;
  const pre = race.board(1199).ids;
  assert.equal(race.gap(pre.get(car), pre.get('4')).ms, -100);
  assert.equal(race.gap(sample(f), sample(f, '4')).ms, 400);
  assert.equal(sample(f).last[0], 1000);
}
console.log('OK · best laps, driver observations, rewinds and classification adjustments');


{
  const f = new RaceFeed(session);
  f.ingest(event(1, 'sector', split, { splitMs: 250 }, 250));
  f.ingest({ ...entry(2, car, 1), receivedAt: 300 });
  assert.equal(sample(f).n, 0);
  assert.deepEqual(f.sector(car, 1, 1), { at: 250, receivedAt: 250, splitMs: 250 });
  assert.equal(f.sector(car, 1, 2), null);
  f.ingest(event(3, 'lap', lap, crossing, 1000));
  assert.equal(sample(f).last[3], 250);
  f.ingest(event(4, 'sector', split, null, 250, 1100, 2));
  assert.equal(f.sector(car, 1, 1), null);
  assert.equal(sample(f).last[3], null);
  f.ingest(event(5, 'entry', { car }, null, 0, 1200, 2));
  assert.equal(sample(f), undefined);
  f.ingest({ ...entry(6, car, 1), receivedAt: 1300, rev: 3 });
  assert.equal(sample(f).n, 1);
}
{
  const f = start();
  assert.deepEqual([...f.replay.byNum.keys()], ['04', '4']);
  assert.equal(sample(f).state, 'Grid');
  assert.throws(() => f.ingest({ ...green, session: 'other' }));
  const first = event(4, 'lap', lap, crossing, 1000);
  assert.equal(f.ingest(first), true);
  assert.equal(f.ingest(first), false);
  assert.equal(f.ingest({ ...first, seq: 5, data: { inPit: false, lapMs: 1000 } }), false);
  assert.throws(() => f.ingest({ ...first, seq: 6, at: 900 }), /conflict/i);
  assert.throws(() => f.ingest(event(3, 'pit.in', visit, {}, 999, 1010)));
  assert.throws(() => f.ingest(event(6, 'pit.in', visit, {}, 900, 990)));
  assert.equal(sample(f).n, 1);
  assert.equal(sample(f).last[3], null);
  f.ingest(event(6, 'sector', split, { splitMs: 350 }, 350, 1200));
  assert.equal(sample(f).last[3], 350);
  assert.deepEqual(f.sector(car, 1, 1), { at: 350, receivedAt: 1200, splitMs: 350 });
  f.ingest(event(7, 'lap', lap, { ...crossing, lapMs: 990 }, 990, 1400, 2));
  assert.equal(sample(f).last[0], 990);
  assert.equal(sample(f).last[3], 350);
  assert.equal(f.ingest({ ...first, seq: 8, receivedAt: 1500 }), false);
  assert.equal(f.replay.end, 1500);
  assert.equal(sample(f).n, 1);
  f.ingest(event(9, 'lap', lap, null, 990, 1600, 3));
  assert.equal(sample(f).n, 0);
  assert.equal(f.ingest({ ...first, seq: 10, receivedAt: 1610 }), false);
  assert.equal(sample(f).n, 0);
  f.ingest(event(11, 'lap', { car, lap: 2 }, crossing, 2000));
  assert.equal(sample(f).n, 0); // no invented first crossing
  f.ingest(event(12, 'lap', lap, crossing, 1000, 2200, 4));
  assert.equal(sample(f).n, 2);
  assert.throws(() => f.advanceTo(2000), RangeError);
}
{
  const f = start();
  f.ingest(event(4, 'pit.in', visit, {}, 100));
  f.advanceTo(130);
  assert.equal(sample(f).state, 'In pits');
  assert.equal(sample(f).stint, 100);
  assert.equal(sample(f).c.drivers.length, 1);
  assert.equal(f.replay.events(sample(f).c, 0, 130, 'stops')[0].after, null);
  f.ingest(event(5, 'driver.change', visit, driver, 180));
  assert.equal(sample(f).who, 0);
  assert.equal(sample(f).c.drivers.length, 1);
  f.ingest(event(6, 'pit.out', visit, {}, 180, 200));
  assert.equal(sample(f).who, 1);
  assert.equal(sample(f).c.driverIds[1], 'second');
  assert.equal(sample(f).stint, 20);
  assert.equal(f.replay.events(sample(f).c, 0, 200, 'stops')[0].kind, 'swap');
  f.ingest(event(7, 'driver.change', visit, null, 180, 210, 2));
  assert.equal(sample(f).who, 0);
  assert.equal(sample(f).stint, 210);
  f.ingest(event(8, 'pit.out', visit, null, 180, 220, 2));
  assert.equal(sample(f).state, 'In pits');
  assert.equal(sample(f).stint, 100);
}
{
  const f = start();
  f.ingest(event(4, 'pit.out', visit, {}, 150));
  assert.equal(sample(f).seen, 0);
  f.ingest(event(5, 'pit.in', visit, {}, 90, 160));
  assert.equal(sample(f).seen, 1);
  assert.equal(sample(f).state, 'On track');
  f.ingest(event(6, 'flag', { id: 'caution' }, { state: 'full-course-yellow' }, 200));
  const msg = { text: 'Procedure A', phase: 'pass-around', cars: [car] };
  f.ingest(event(7, 'control', { id: 'a' }, msg, 250));
  msg.cars.push('4');
  f.advanceTo(290);
  assert.equal(sample(f, '4').c.journal.length, 0);
  assert.equal(f.replay.yellowTime(0, 290), 90);
  assert.deepEqual(f.replay.waveAt(290), { time: 250, final: false });
  f.ingest(event(8, 'control', { id: 'b' }, { ...msg, phase: 'end' }, 260, 300));
  assert.equal(f.replay.waveAt(300), null);
  f.ingest(event(9, 'flag', { id: 'restart' }, { state: 'green' }, 280, 310));
  assert.equal(f.replay.yellowTime(0, 310), 80);
  f.ingest(event(10, 'flag', { id: 'caution' }, null, 200, 315, 2));
  assert.equal(f.replay.yellowTime(0, 315), 0);
  f.ingest(event(11, 'retirement', { car }, {}, 330));
  assert.equal(sample(f).state, 'Retired');
  f.ingest(event(12, 'retirement', { car }, null, 330, 340, 2));
  assert.equal(sample(f).state, 'On track');
  assert.equal(sample(f).pos, 1);
  const results = [{ car: '4', position: 1, bestMs: null }, { car, position: 2, bestMs: null }];
  f.ingest(event(13, 'classification', {}, { results }, 400, 450));
  assert.equal(sample(f).pos, 2);
  assert.equal(f.replay.board(449).ids.get(car).pos, 1);
  f.ingest(event(14, 'classification', {}, null, 400, 500, 2));
  assert.equal(sample(f).pos, 1);
}
console.log('OK · event contract, arrival, revisions, open stops, control and classification');

// One car gets back onto the lead lap. A late rival crossing, late sector
// evidence and a corrected flag can all change the explanation independently.
{
  const f = start();
  let seq = f.seq;
  const addLap = (n, lap, at, lapMs, seen = at) =>
    f.ingest(event(++seq, 'lap', { car: n, lap }, { lapMs, inPit: false }, at, seen));
  const gain = () => f.replay.journey(sample(f).c, 0, f.replay.end).recoveries[0];
  addLap('4', 1, 1000, 1000);
  addLap('4', 2, 1950, 950);
  addLap(car, 1, 2000, 2000);
  addLap(car, 2, 2900, 900);
  f.advanceTo(3199);
  assert.equal(gain().reason, 'pending');
  addLap('4', 3, 3000, 1050, 3200);
  assert.equal(gain().kind, 'track');
  assert.equal(gain().sector, null);
  for (const [n, lap, start, splits] of [
    [car, 2, 2000, [300, 200, 400]], ['4', 3, 1950, [300, 400, 350]],
  ]) {
    let at = start;
    splits.forEach((splitMs, i) => {
      at += splitMs;
      f.ingest(event(++seq, 'sector', { car: n, lap, sector: i + 1 }, { splitMs }, at, 3300));
    });
  }
  assert.equal(gain().sector, 2);
  f.ingest(event(++seq, 'flag', { id: 'x' }, { state: 'full-course-yellow' }, 2350, 3400));
  assert.equal(gain().kind, 'unclear');
  f.ingest(event(++seq, 'flag', { id: 'x' }, null, 2350, 3500, 2));
  assert.equal(gain().kind, 'track');
  f.ingest(event(++seq, 'lap', { car, lap: 2 }, { lapMs: 900, inPit: null }, 2900, 3530, 2));
  assert.equal(gain().kind, 'unclear');
  f.ingest(event(++seq, 'lap', { car, lap: 2 }, { lapMs: 900, inPit: false }, 2900, 3550, 3));
  assert.equal(gain().kind, 'track');
  f.ingest(event(++seq, 'flag', { id: 'start' }, null, 0, 3600, 2));
  assert.equal(f.replay.flagAt(3000), 'UNKNOWN');
  assert.equal(gain().kind, 'unclear');
}
console.log('OK · delayed confirmation, delayed splits and corrected flag evidence');

const { play } = require('./simulate.js');
async function testPacing() {
  const items = [green, { receivedAt: 1000 }, { receivedAt: 1000 }, { receivedAt: 2000 }];
  for (const speed of [0, 0.5, 1, 20]) {
    let clock = 137;
    const times = [];
    await play(items, speed, () => times.push(clock - 137), () => clock, (ms) => { clock += ms; });
    assert.deepEqual(times, items.map((e) => speed ? e.receivedAt / speed : 0));
  }
  await assert.rejects(play(items, -1, () => {}), RangeError);
  console.log('OK · unpaced, slow, real-time and accelerated delivery');
}
testPacing().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

// Restore a withdrawal even when the last packet was a resend of the
// older revision. An incomplete pit visit must survive serialization too.
{
  const before = start();
  before.ingest(event(4, 'pit.in', visit, {}, 10));
  before.ingest(event(5, 'driver.change', visit, driver, 20));
  before.ingest(event(6, 'sector', split, { splitMs: 24 }, 24));
  before.ingest(event(7, 'sector', split, null, 24, 25, 2));
  assert.equal(before.ingest(event(8, 'sector', split, { splitMs: 24 }, 24, 26)), false);
  const saved = JSON.parse(JSON.stringify(before.snapshot()));
  assert.equal(saved.count, 6);
  const restored = RaceFeed.restore(session, saved, 10);
  assert.deepEqual(restored.replay, before.replay);
  assert.equal(restored.rewindTo(25), false);
  assert.equal(restored.ingest(event(9, 'sector', split, { splitMs: 24 }, 24, 27)), false);
  assert.equal(restored.sector(car, 1, 1), null);
  restored.ingest(event(10, 'pit.out', visit, {}, 20, 28));
  assert.equal(restored.replay.byNum.get(car).handovers.length, 1);
  assert.equal(restored.rewindTo(26), true);
  assert.deepEqual(restored.snapshot(), saved);
  assert.throws(() => RaceFeed.restore('wrong', saved), /snapshot/);
  assert.throws(() => RaceFeed.restore(session, { ...saved, time: 24 }), /snapshot/);
  assert.throws(() => RaceFeed.restore(session, { ...saved, last: saved.facts[0] }), /anchor/);
  const repeated = [...saved.facts, saved.facts[0]];
  assert.throws(() => RaceFeed.restore(session, { ...saved, count: repeated.length, facts: repeated }), /snapshot/);
  console.log('OK · snapshot preserves withdrawal, unpaired change, last delivery and undo boundary');
}
