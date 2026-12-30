// A declared roster contains possible drivers, including those who never race.
const assert = require('node:assert/strict');
const { BroadcastSession } = require('./broadcast.js');
const { readEvent } = require('./events.js');
const { daytonaEvents } = require('./daytona.js');
const { demoRace } = require('./demo.js');
const session = 'grid';
const log = [];
const send = (type, key, data, at) => log.push({ v: 1, seq: log.length + 1, session,
  type, key, data, at, receivedAt: at, rev: 1 });
const car = '03', starter = { driverId: 'a', driver: 'Alex' };
const first = { driverId: 'b', driver: 'Taylor' };
const unused = { driverId: 'c', driver: 'Taylor' };
const info = { class: 'GT', grid: 1, team: 'Test', model: 'Test', ...starter };
send('session', {}, { localStartMs: 0 }, 0);
send('entry', { car }, { ...info, roster: [unused, first, starter] }, 0);
send('entry', { car: '3' }, { ...info, grid: 2 }, 0);
for (const [visit, at, to] of [['1', 3000, first], ['2', 6000, first], ['3', 9000, starter]]) {
  const key = { car, visit };
  send('pit.in', key, {}, at - 1000);
  send('pit.out', key, {}, at);
  send('driver.change', key, to, at);
}
const create = state => new BroadcastSession(session, log, 10000, state ?? { delay: 500 });
const test = create();
assert.throws(() => readEvent({ ...log[1], data: { ...info, roster: [first, first] } }), /duplicate/i);
assert.throws(() => readEvent({ ...log[1], data: { ...info, roster: [{ ...first, stint: 1 }] } }));
assert.deepEqual(test.race.byNum.get(car).drivers, ['Alex']);
assert.deepEqual([...test.driversFor(car).keys()].sort(), ['a', 'b', 'c']);
assert.deepEqual([...test.driversFor('3').keys()], ['a']);
assert.throws(() => test.follow('3', 'b'));
assert.throws(() => test.follow('03', 'x'));
assert.throws(() => test.follow('missing', null));
for (const id of ['b', null, 'c']) {
  const b = create();
  b.follow(car, id);
  b.advance(3499);
  assert.equal(b.notice, null);
  const loaded = create(JSON.parse(JSON.stringify(b.state())));
  loaded.advance(1);
  assert.equal(loaded.noticeCount, id === 'c' ? 0 : 1);
  if (id === 'b') assert.equal(loaded.notice.incoming, true);
  const resumed = BroadcastSession.recover(session, log, 10000, loaded.checkpoint(),
    { session, source: 9500, through: 9000, to: log.length,
      packets: log.slice(loaded.offset).map((event, i) => ({ offset: loaded.offset + i + 1, event })) });
  const again = create(resumed.state());
  assert.deepEqual(again.watch, { car, id });
  const visits = [];
  while (again.notice) { visits.push(again.notice.visit); again.dismiss(); }
  assert.deepEqual(visits, id === 'c' ? [] : ['1','3']);
  again.seek(0);
  again.advance(9500);
  assert.equal(again.noticeCount, 0);
}
const demo = demoRace(), focus = demo.cars.find(c => c.n === '75');
const grid = snapshot => Array.from(daytonaEvents(snapshot)).find(e => e.key.car === '75' && e.type === 'entry');
const declared = grid(demo);
assert.equal(declared.data.roster.length, 4);
focus.drivers = [focus.drivers[0], 'Undeclared'];
focus.pits = [];
assert.deepEqual(grid(demo), declared);
const raw = log.map(e => structuredClone(e));
delete raw[1].data.roster;
const without = new BroadcastSession(session, raw, 10000);
without.follow(car, null);
without.advance(3000);
assert.equal(without.notice.after, 'Taylor');
console.log('PASS · pre-race entry list, first stint, same names, unused driver, whole car, legacy and recovery');
