// Full offline drill. Requires a local replay.json.gz, just like test_daytona.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { gunzipSync } = require('node:zlib');
const { daytonaEvents, daytonaSession: session } = require('./daytona.js');
const { BroadcastSession } = require('./broadcast.js');
const { handoverCut, dropHandover, backfill } = require('./recovery.js');

const data = JSON.parse(gunzipSync(fs.readFileSync(path.join(__dirname, 'replay.json.gz'))));
const { end } = data;
const log = Array.from(daytonaEvents(data));
const cut = handoverCut(log, '75');
const delay = 30000;
function start() {
  const view = new BroadcastSession(session, log, end, { source: delay, delay });
  view.follow('75', '75:0');
  return view;
}
const reference = start();
const interrupted = start();
const expected = [], actual = [];
function collect(view, alerts) {
  while (view.notice) {
    alerts.push(view.notice);
    view.dismiss();
  }
}
let samples = 0;
function compare(view) {
  assert.equal(view.time, reference.time);
  assert.equal(view.offset, reference.offset);
  const a = view.race.board(view.time), b = reference.race.board(reference.time);
  assert.equal(a.all.length, 60);
  assert.equal(a.flag, b.flag);
  assert.deepEqual(a.wx, b.wx);
  for (let i = 0; i < a.all.length; i++) {
    const { c, ...row } = a.all[i];
    const { c: other, ...baseline } = b.all[i];
    assert.equal(c.n, other.n);
    assert.deepEqual(row, baseline, 'Standings for #' + c.n + ' at ' + view.time);
    assert.deepEqual(view.race.gap(a.all[i], a.classes[c.cls][0]),
      reference.race.gap(b.all[i], b.classes[other.cls][0]));
    samples++;
  }
  collect(reference, expected);
  collect(view, actual);
  assert.deepEqual(actual, expected);
}
function runTo(view, time) {
  while (view.time < time) {
    const step = Math.min(60000, time - view.time);
    reference.advance(step);
    view.advance(step);
    compare(view);
  }
}
function compareHistory(view) {
  for (const key of ['flags', 'weather', 'rc', 'cars', 'officialAt', 'checkered'])
    assert.deepEqual(view.race[key], reference.race[key], key);
  for (const c of view.race.cars) {
    for (const scope of ['focus', 'control', 'stops'])
      assert.deepEqual(view.race.events(c, 0, view.time, scope),
        reference.race.events(reference.race.byNum.get(c.n), 0, view.time, scope));
  }
  // All logical keys in this archive are unique. Check every ordered fact,
  // including every sector, against the input as well as the control run.
  const a = view.checkpoint(), b = reference.checkpoint();
  assert.ok(a === b, 'Different serialized race or alert state');
  const { facts } = JSON.parse(a).feed;
  assert.equal(facts.length, view.offset);
  for (let i = 0; i < facts.length; i++) assert.deepEqual(facts[i], log[i], 'Delivery ' + (i + 1));
}
compare(interrupted);
runTo(interrupted, cut.at - 1 - delay);
const drop = dropHandover(interrupted, log, cut);
reference.advance(delay);
assert.equal(interrupted.disconnected, true);
assert.equal(interrupted.staleFor, 60000);
assert.equal(interrupted.time, cut.at - 1);
assert.equal(interrupted.offset, cut.exitOffset - 1);
assert.equal(drop.staged.length, 1);
assert.equal(drop.staged[0].event.type, 'pit.out');
const held = interrupted.race.board(interrupted.time).ids.get('75');
assert.equal(held.state, 'In pits');
assert.equal(held.driver, 'Maro Engel');
assert.equal(held.pit[1], Infinity);
assert.equal(held.c.handovers.length, 0);
assert.equal(interrupted.noticeCount, 0);
interrupted.seek(end);
compare(interrupted);
console.log('PASS · dropped after exit packet %d, certified through %d, stale %d ms',
  cut.exitOffset, interrupted.offset, interrupted.staleFor);

// Cross an actual JSON file boundary. The reader has no access to the
// archive prefix. A separate sender can reissue the last committed packet.
const dir = fs.mkdtempSync(path.join(tmpdir(), 'stint-'));
let wire;
try {
  const file = path.join(dir, 'timing.stint-snapshot.json');
  fs.writeFileSync(file, drop.wire, { mode: 0o600 });
  wire = fs.readFileSync(file, 'utf8');
} finally {
  fs.rmSync(dir, { recursive: true });
}
const batch = JSON.parse(JSON.stringify(backfill(session, log, end, interrupted, drop)));
const prefix = interrupted.offset;
const tail = new Proxy(log, {
  get(target, key) {
    if (typeof key === 'string' && /^\d+$/.test(key) && Number(key) < prefix)
      throw new Error('Attempt to replay pre-snapshot history');
    return target[key];
  },
});
const recover = (packets, checkpoint = wire) =>
  BroadcastSession.recover(session, tail, end, checkpoint, { ...batch, packets });
const missing = batch.packets.filter((x) => x.offset !== cut.exitOffset + 1);
assert.throws(() => recover(missing), /Missing/);
assert.throws(() => recover(batch.packets.slice(0, -1)), /Incomplete/);
const conflict = structuredClone(batch.packets);
conflict.filter((x) => x.offset === cut.exitOffset + 1)[1].event.data.driver = 'Different';
assert.throws(() => recover(conflict), /Conflicting/);
assert.throws(() => recover([...batch.packets, { offset: batch.to + 1, event: log[batch.to] }]), /Unexpected/);
const corrupt = JSON.parse(wire);
corrupt.feed.facts.pop();
assert.throws(() => recover(batch.packets, JSON.stringify(corrupt)), /snapshot/);
assert.throws(() => BroadcastSession.recover(session, tail, end, wire,
  { ...batch, session: 'another-race' }), /Incompatible/);
assert.equal(interrupted.noticeCount, 0);
assert.equal(interrupted.offset, prefix);
assert.equal(interrupted.race.byNum.get('75').handovers.length, 0);
console.log('PASS · rejected a missing change, truncated tail, conflict, extra packet, damaged snapshot and wrong session');

const resumed = recover(batch.packets);
assert.equal(resumed.disconnected, false);
assert.equal(resumed.staleFor, 0);
assert.equal(resumed.time, interrupted.source - delay);
assert.equal(resumed.recovery.duplicates, 3);
assert.equal(resumed.noticeCount, 1);
assert.equal(resumed.notice.before, 'Maro Engel');
assert.equal(resumed.notice.after, 'Kenny Habul');
assert.equal(resumed.notice.at, cut.at);
reference.advance(interrupted.staleFor);
compare(resumed);
compareHistory(resumed);
console.log('PASS · resumed from %d through %d with %d repeated packets and one handover alert',
  prefix, resumed.offset, resumed.recovery.duplicates);

runTo(resumed, end);
compareHistory(resumed);
assert.equal(resumed.offset, log.length);
const swaps = resumed.race.cars.flatMap((c) => c.handovers);
assert.equal(swaps.length, log.filter((e) => e.type === 'driver.change').length);
const watched = reference.race.byNum.get('75').handovers.filter((x) => x.from === '75:0' || x.to === '75:0');
assert.deepEqual(actual.map((x) => x.visit), watched.map((x) => x.visit));
assert.equal(new Set(actual.map((x) => x.visit)).size, actual.length);
console.log('PASS · %d events, %d handovers, %d watched-driver alerts, %d car comparisons, all race logs matched',
  resumed.offset, swaps.length, actual.length, samples);

// Exercise every cut individually with the car's entry and pit channel.
// Original sequence numbers stay sparse. An old archive may lack a grid
// roster, while a new one supports first-stint and whole-car watches.
let outgoing = 0, incoming = 0, wholeCar = 0, firstStints = 0;
for (const c of reference.race.cars) {
  const visits = log.filter((e) => e.type === 'session' || (e.key.car === c.n &&
    ['entry', 'pit.in', 'pit.out', 'driver.change'].includes(e.type)));
  const known = new Set([c.driverIds[0], ...c.roster.map(d => d.driverId)]);
  const seen = new Set([c.driverIds[0]]);
  let previous = 0;
  for (const change of c.handovers) {
    const split = handoverCut(visits, c.n, change.visit);
    const offset = Math.min([0, 1, 30000, 120000][outgoing % 4], split.at - previous - 1);
    for (const id of [change.from, change.to, null].filter(x => x === null || known.has(x))) {
      const state = { source: split.at - 1, delay: offset };
      const viewer = new BroadcastSession(session, visits, end, state);
      viewer.follow(c.n, id);
      const partial = dropHandover(viewer, visits, split, 1);
      assert.equal(viewer.noticeCount, 0);
      assert.equal(viewer.race.board(viewer.time).ids.get(c.n).state, 'In pits');
      const page = backfill(session, visits, end, viewer, partial);
      const result = BroadcastSession.recover(session, visits, end, partial.wire, page);
      assert.equal(result.time, change.at);
      assert.equal(result.noticeCount, 1);
      assert.deepEqual(result.notice, { ...change, car: c.n, incoming: change.to === id });
      if (id === null) wholeCar++;
      else if (result.notice.incoming) {
        incoming++;
        if (!seen.has(id)) firstStints++;
      } else outgoing++;
      result.dismiss();
      result.seek(change.at - 1);
      result.advance(1);
      assert.equal(result.notice, null);
    }
    known.add(change.to);
    seen.add(change.to);
    previous = change.at;
  }
}
assert.equal(outgoing, swaps.length);
assert.equal(wholeCar, swaps.length);
const firstAppearances = reference.race.cars.reduce((n, c) => n + c.driverIds.length - 1, 0);
assert.equal(incoming - firstStints, swaps.length - firstAppearances);
if (reference.race.cars.every(c => c.roster.length)) assert.equal(firstStints, firstAppearances);
console.log('PASS · %d outgoing, %d incoming (%d first stints), %d car watches', outgoing, incoming, firstStints, wholeCar);
