// Run with Node 18+ from any directory.
const assert = require('node:assert/strict');
const { gunzipSync } = require('node:zlib');
const { readFileSync } = require('node:fs');
const { Replay } = require('./engine.js');
const d = new Replay(JSON.parse(gunzipSync(readFileSync(__dirname + '/replay.json.gz'))));
const grid = d.board(0);
assert.equal(grid.all.length, 60);
assert.equal(grid.all[0].c.n, '93');
assert.equal(grid.ids.get('04').c.cls, 'LMP2');
assert.equal(grid.ids.get('4').c.cls, 'GTDPRO');
assert.equal(grid.ids.get('023').c.cls, 'GTD');
assert.equal(grid.ids.get('23').c.cls, 'GTP');
let lapCount = 0,
  pitCount = 0;
for (const c of d.cars) {
  for (let i = 0; i < c.laps.length; i++) {
    const [t, time, who] = c.laps[i];
    const x = d.sample(c, t);
    assert.equal(d.sample(c, t - 1).n, i);
    assert.equal(x.n, i + 1);
    assert.equal(x.last[1], time);
    if (!x.last[6]) assert.equal(x.who, who, c.n + ' on lap ' + (i + 1));
    lapCount++;
  }
  for (const [a, b, p, q] of c.pits) {
    assert.equal(d.sample(c, a).state, 'In pits', c.n + ' at ' + a);
    assert.equal(d.sample(c, a).who, p);
    assert.equal(d.sample(c, b).who, q);
    assert.notEqual(d.sample(c, b).state, 'In pits');
    pitCount++;
  }
  if (c.out !== null) assert.equal(d.sample(c, c.out).state, 'Retired');
}
assert.equal(lapCount, 36756);
assert.equal(pitCount, 1525);
assert.equal(d.yellows.length, 9);
assert.equal(d.rc.length, 427);
assert.equal(d.yellowTime(0, d.end), 31761345);
for (const [a, b] of d.yellows) {
  assert.equal(d.board(a).flag, 'FCY');
  assert.equal(d.board(b).flag, 'GF');
}
const amg = d.byNum.get('75');
const at = 85920000;
const recap = d.summary(amg, at - 3600000, at);
assert.equal(recap.now.n, 656);
assert.equal(recap.now.driver, 'Maro Engel');
assert.equal(recap.now.pos, 2);
assert.equal(recap.stops, 1);
assert.equal(recap.yellow, 0);
assert.ok(recap.events.every((e) => e.at <= at));
const change = amg.pits.find((p) => p[2] !== p[3]);
assert.equal(d.summary(amg, change[0] - 1, change[1] - 1).drivers.length, 1);
assert.equal(d.summary(amg, change[0] - 1, change[1]).drivers.length, 2);
const duel = (t) => {
  const b = d.board(t);
  return d.gap(b.ids.get('75'), b.ids.get('1')).ms;
};
assert.equal(duel(at), 2619);
assert.equal(duel(d.end), 2223);
assert.equal(d.board(d.end).ids.get('75').state, 'Finished');
const final = d.board(d.end);
assert.equal(final.all[0].c.n, '7');
assert.equal(final.all[0].n, 705);
for (const a of final.all) assert.equal(a.overall, a.c.finish);
assert.deepEqual(
  ['GTP', 'LMP2', 'GTDPRO', 'GTD'].map((k) => final.classes[k][0].c.n),
  ['7', '04', '1', '57'],
);
console.log(
  'OK · 60 entries · ' +
    lapCount +
    ' crossings · ' +
    pitCount +
    ' pit visits · 9 yellows · final classification',
);
const late = d.board(at);
assert.equal(d.duel(late.ids.get('75'), late.ids.get('1')).gain, 1847);
assert.equal(d.duel(late.ids.get('75'), late.ids.get('1'), at - 60000), null);
assert.equal(d.duel(d.board(51000000).ids.get('75'), d.board(51000000).ids.get('1')), null);
const swapped = d.board(3300000);
assert.equal(d.gap(swapped.ids.get('99'), swapped.ids.get('43')), null);
for (let t = 0; t < d.end; t += 60000) {
  const board = d.board(t);
  for (const list of [board.all, ...Object.values(board.classes)]) {
    for (const a of list) {
      const gap = d.gap(a, list[0]);
      assert.ok(gap === null || gap.laps > 0 || gap.ms >= 0);
      assert.ok(!a.last || a.last[0] <= t);
    }
  }
}
console.log('OK · class gaps sampled at every minute · catch-up battle and caution checks');

// A long window with identical endpoints must include the P13 dip and all recoveries.
const fromSat = (14 * 60 + 10) * 60000 - d.localStart;
const toSun = (24 * 60 + 8 * 60 + 10) * 60000 - d.localStart;
const morning = d.summary(amg, fromSat, toSun);
const j = morning.journey;
assert.deepEqual([morning.prev.pos, morning.now.pos, j.worst.pos, j.best.pos], [2, 2, 13, 1]);
assert.equal(j.losses.length, 5);
assert.equal(j.timeDown, 2823076);
assert.equal(j.losses[0].back - j.losses[0].at, 1835792);
assert.ok(j.losses.every((x) => x.peak === 1 && x.back !== null));
const firstDown = j.losses[0];
const mid = d.summary(amg, firstDown.at + 1000, firstDown.back - 1);
assert.equal(mid.journey.losses[0].back, null);
assert.equal(mid.journey.timeDown, firstDown.back - firstDown.at - 1001);
assert.equal(d.summary(amg, firstDown.at, firstDown.back).journey.losses[0].back, firstDown.back);
assert.equal(d.summary(amg, firstDown.back, firstDown.back + 500).journey.losses.length, 0);
assert.equal(d.summary(amg, 0, firstDown.at - 1).journey.timeDown, 0);
assert.throws(() => d.summary(amg, 12000, 11000), RangeError);
assert.throws(() => d.summary(amg, 0, d.end + 1), RangeError);
assert.equal(d.summary(amg, 0, 0).journey.timeDown, 0);
assert.equal(
  d.summary(amg, change[0] + 1, change[1] - 1).events.filter((x) => x.kind === 'entry').length,
  0,
);
console.log('OK · overnight P2 → P13 → P1 → P2 · five lead-lap recoveries');
const { countAt } = require('./engine.js');
for (let at = 0; at <= d.end; at += 60000) {
  const b = d.board(at);
  for (const s of b.all) {
    const trace = d.traceClass(s.c.cls).get(s.c.n);
    const point = trace[countAt(trace, at, 'at') - 1];
    assert.equal(point.pos, s.pos);
    assert.equal(point.down, d.gap(s, b.classes[s.c.cls][0])?.laps || 0);
  }
}
for (const c of d.cars) {
  const j = d.journey(c, 0, d.end);
  assert.equal(j.points.at(-1).pos, final.ids.get(c.n).pos);
  assert.ok(j.timeDown >= 0 && j.timeDown <= j.activeEnd);
  if (c.out !== null) assert.ok(j.losses.every((e) => e.until <= c.out));
}
console.log('OK · class position and deficit history matched all 60 cars every minute');

// Lap recovery attribution. All evidence must be available by the chosen end,
// even when replay is paused much later.
const gains = j.recoveries;
assert.deepEqual(
  gains.map((e) => e.kind),
  ['wave', 'pit', 'pit', 'pit', 'track'],
);
assert.deepEqual(
  gains.map((e) => e.at),
  j.losses.map((e) => e.back),
);
assert.deepEqual(
  gains.map((e) => e.lap),
  [92, 125, 222, 255, 319],
);
assert.deepEqual(
  gains.map((e) => e.leader),
  ['911', '1', '4', '1', '4'],
);
assert.equal(gains[0].wave.final, true);
assert.equal(gains[0].at - gains[0].wave.time, 50404);
assert.equal(gains[1].at - gains[1].entry, 8154);
assert.equal(gains[2].inPitGap, 348);
assert.equal(gains[3].at - gains[3].entry, 23741);
const engel = gains[4];
assert.equal(engel.driver, 'Maro Engel');
assert.equal(engel.rivalDriver, 'Tommy Milner');
assert.equal(engel.previousPass.car, '3');
assert.deepEqual([engel.behind, engel.ahead, engel.sector], [426, 393, 2]);
const since = (e, t) => d.summary(amg, e.at - 1, t).journey.recoveries[0];
assert.equal(since(engel, engel.at - 1), undefined);
assert.equal(since(engel, engel.at).kind, 'unclear');
assert.equal(since(engel, engel.confirmed - 1).reason, 'pending');
assert.deepEqual(since(engel, engel.confirmed), engel);
assert.equal(since(gains[2], gains[2].at + 347).inPitGap, null);
assert.equal(since(gains[2], gains[2].at + 348).inPitGap, 348);
assert.equal(d.journey(amg, engel.at, d.end).recoveries.length, 0);
assert.equal(d.journey(amg, firstDown.at, firstDown.back - 1).recoveries.length, 0);
assert.equal(d.journey(amg, firstDown.back - 1, firstDown.back).recoveries[0].kind, 'wave');
assert.equal(d.waveAt(gains[0].wave.time - 1), null);
assert.equal(d.waveAt(gains[0].wave.time).final, true);
assert.equal(d.waveAt(gains[0].wave.time + 84313), null);
assert.equal(d.waveAt(d.rc.find((x) => x[1] === 'COMMENCE PASS AROUND')[0]).final, false);
assert.equal(d.waveAt(d.rc.find((x) => x[1] === 'PITS OPEN PROTOTYPE' && x[0] > 7500000)[0]), null);
console.log(
  'OK · #75 wave, three pit cycles and a green pass in sector 2 · no future confirmation',
);

const fullGains = (n) => d.journey(d.byNum.get(n), 0, d.end).recoveries;
assert.ok(fullGains('343').some((e) => e.kind === 'track' && e.leader === '04'));
assert.ok(fullGains('59').some((e) => e.kind === 'wave' && e.from === 22 && e.down === 21));
assert.ok(fullGains('2').some((e) => e.kind === 'track' && e.down === 35));
assert.ok(fullGains('93').some((e) => e.kind === 'pit' && e.yellow));
assert.ok(fullGains('023').some((e) => e.kind === 'unclear' && e.reason === 'caution'));
const counts = { pit: 0, wave: 0, track: 0, unclear: 0 };
const classes = new Set();
for (const car of d.cars) {
  const full = d.journey(car, 0, d.end);
  assert.deepEqual(
    full.recoveries.filter((e) => e.down === 0).map((e) => e.at),
    full.losses.filter((x) => x.back !== null).map((x) => x.back),
  );
  for (const e of full.recoveries) {
    counts[e.kind]++;
    classes.add(car.cls);
    assert.equal(e.from - e.down, 1);
    assert.equal(car.laps[e.lap - 1][0], e.at);
    assert.ok(e.at <= full.activeEnd);
    const leader = d.byNum.get(e.leader);
    assert.equal(car.cls, leader.cls);
    assert.equal(d.board(e.at - 1).classes[car.cls][0].c.n, e.leader);
    if (e.kind === 'pit') {
      assert.ok(
        leader.pits.some(
          ([a, b]) => a === e.entry && a <= e.at && b > leader.laps[e.lap + e.down - 1][0],
        ),
      );
    } else if (e.kind === 'wave') {
      assert.equal(d.board(e.at).flag, 'FCY');
      assert.ok(d.waveAt(e.at));
      assert.ok(!car.pits.some(([a, b]) => a <= e.at && b > car.laps[e.lap - 2][0]));
    } else if (e.kind === 'track') {
      assert.ok(e.ahead > 0 && e.behind > 0);
      assert.equal(d.yellowTime(car.laps[e.lap - 2][0] - e.behind, e.confirmed), 0);
      assert.equal(e.confirmed, leader.laps[e.lap + e.down][0]);
      assert.equal(d.journey(car, e.at - 1, e.confirmed - 1).recoveries[0].kind, 'unclear');
    }
    // Changing the left boundary must not change how a crossing is classified.
    assert.deepEqual(d.journey(car, e.at - 1, d.end).recoveries[0], e);
  }
}
assert.equal(classes.size, 4);
assert.deepEqual(counts, { pit: 285, wave: 10, track: 9, unclear: 8 });
console.log('OK · all 312 class lap gains, including partial recoveries', counts);
