// Clocks are in elapsed milliseconds. The transport always supplies raw order.
const assert = require('node:assert/strict');
const { BroadcastSession } = require('./broadcast.js');
const session = 'video-test', car = '03', visit = { car, visit: 'stop' };
const exit = 600000, delay = 30000, end = 900000;
const entry = { class: 'GT', grid: 1, team: 'Team', model: 'GT', driver: 'First', driverId: 'a' };
const driver = { driver: 'Second', driverId: 'b' };
function packets(lag, outLag = 0, extra = []) {
  return [
    ['session', {}, { localStartMs: 0 }, 0],
    ['entry', { car }, entry, 0],
    ['pit.in', visit, {}, exit - 60000],
    ['pit.out', visit, {}, exit, exit + outLag],
    ['driver.change', visit, driver, exit, exit + lag],
    ['lap', { car, lap: 1 }, { lapMs: exit + 1, inPit: false }, exit + 1],
    ['flag', { id: 'next' }, { state: 'red' }, exit + 1],
    ['control', { id: 'msg' }, { text: 'Later', cars: [], phase: null }, exit - 1, exit + 2],
    ...extra,
  ].map(([type, key, data, at, receivedAt = at, rev = 1]) =>
    ({ v: 1, session, type, key, data, at, receivedAt, rev }))
    .sort((a, b) => a.receivedAt - b.receivedAt)
    .map((e, i) => ({ ...e, seq: (i + 1) * 3 }));
}
function start(log, state = {}) {
  const b = new BroadcastSession(session, log, end, { delay, source: exit - 1, ...state });
  b.follow(car, 'a');
  return b;
}
const selected = b => b.race.board(b.time).ids.get(car);
for (const [lag, outLag, hold, due] of [
  [0, 0, 0, 30000], [20000, 0, 0, 30000], [45000, 0, 0, 45000],
  [20000, 25000, 0, 30000], [2000, 45000, 0, 45000],
  [20000, 0, 15000, 35000], [20000, 0, 40000, 60000],
]) {
  const log = packets(lag, outLag), raw = JSON.stringify(log);
  const b = start(log, { minDelay: hold });
  b.advance(due);
  assert.equal(b.notice, null, 'before deadline');
  assert.equal(selected(b).driver, 'First');
  b.advance(1);
  assert.equal(b.source, exit + due);
  assert.equal(b.noticeCount, 1);
  assert.equal(b.notice.receivedAt, exit + Math.max(lag, outLag));
  assert.equal(selected(b).driver, 'Second');
  assert.equal(b.race.events(selected(b).c, 0, b.time, 'stops')[0].after, 'Second');
  if (b.time === exit) {
    assert.equal(selected(b).n, 0);
    assert.equal(b.race.flags.length, 0);
    assert.equal(b.race.rc.length, 0);
  }
  const reloaded = new BroadcastSession(session, log, end, JSON.parse(JSON.stringify(b.state())));
  assert.deepEqual(reloaded.notice, b.notice);
  const batch = { session, source: b.source, through: b.time, to: b.offset, packets: [] };
  const restored = BroadcastSession.recover(session, log, end, b.checkpoint(), batch);
  assert.deepEqual(restored.notice, b.notice);
  restored.dismiss();
  restored.seek(exit - 1);
  assert.equal(selected(restored).driver, 'First');
  restored.advance(100000);
  assert.equal(restored.notice, null);
  assert.equal(selected(restored).driver, 'Second');
  assert.equal(JSON.stringify(log), raw);
}
const late = packets(20000);
const historical = start(late, { timing: 'receipt' });
historical.advance(50000);
assert.equal(historical.notice, null);
historical.advance(1);
assert.equal(historical.noticeCount, 1);
const stalled = start(late);
stalled.disconnect(3);
stalled.advance(70000);
assert.equal(stalled.notice, null);
assert.equal(selected(stalled).state, 'In pits');
// A checkpoint taken after the buffer runs dry cannot see the missing
// confirmation until a complete batch has been accepted.
const beforeExit = start(late, { source: exit });
beforeExit.disconnect(4);
beforeExit.advance(delay);
assert.equal(beforeExit.notice, null);
const restored = BroadcastSession.recover(session, late, end, beforeExit.checkpoint(), {
  session, source: exit + 60000, through: exit + 30000, to: late.length,
  packets: late.slice(4).map((event, i) => ({ offset: i + 5, event })),
});
assert.equal(restored.noticeCount, 1);
const rewound = start(late);
rewound.advance(30001);
rewound.setDelay(31000);
assert.equal(rewound.notice, null);
assert.equal(selected(rewound).driver, 'First');
rewound.setDelay(30000);
assert.equal(selected(rewound).driver, 'Second');
assert.equal(rewound.noticeCount, 0);
for (const extra of [
  [['driver.change', visit, null, exit, exit + 21000, 2]],
  [['driver.change', visit, { driverId: 'c', driver: 'Revised' }, exit, exit + 21000, 2]],
]) {
  const b = start(packets(20000, 0, extra));
  b.advance(30001);
  assert.equal(b.notice, null);
  assert.equal(selected(b).driver, 'First');
  b.advance(21000);
  assert.equal(selected(b).driver, extra[0][2]?.driver ?? 'First');
}
const wrong = packets(20000);
wrong.find(e => e.type === 'driver.change').at--;
const mismatch = start(wrong);
mismatch.advance(30001);
assert.equal(mismatch.notice, null);
console.log('PASS · video sync, provider hold, receipt replay, no future laps or corrections, restore and rewind');
