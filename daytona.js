// Offline adapter for the local v1 snapshot produced by import_daytona.py.
// Only this adapter and the existing viewer need to know the packed layout.
const daytonaPhase = typeof module === 'undefined' ? replayControlPhase : require('./engine.js').replayControlPhase;
// Only the original Daytona archive predates session metadata.
const daytonaSession = 'daytona-2026-race';
function sessionId(snapshot) {
  return snapshot.info?.id ?? daytonaSession;
}
const flags = { GF: 'green', FCY: 'full-course-yellow', FF: 'checkered', RED: 'red' };

// The starting driver keeps the legacy ID. Other grid IDs depend only on
// the declared roster, never on the order of appearances or participation.
function daytonaDriver(c, name) {
  const slot = c.roster?.indexOf(name) ?? -1;
  const id = name === c.drivers[0] ? '0' : slot >= 0 ? 'grid-' + slot : c.drivers.indexOf(name);
  return { driverId: c.n + ':' + id, driver: name };
}

function* daytonaEvents(snapshot) {
  if (snapshot.version !== 1) throw new TypeError('Unsupported snapshot version');
  const session = sessionId(snapshot);
  const queue = [];
  function add(type, key, data, at, receivedAt = at) {
    queue.push({ v: 1, session, seq: 0, receivedAt, at, rev: 1, type, key, data });
  }
  const metadata = { localStartMs: snapshot.localStart };
  if (snapshot.practice) metadata.scoring = 'best-lap';
  add('session', {}, metadata, 0);
  for (const c of snapshot.cars) {
    const car = c.n;
    const driver = (i) => daytonaDriver(c, c.drivers[i]);
    add('entry', { car }, {
      class: c.cls, grid: c.grid, team: c.team, model: c.model, ...driver(0),
      ...(c.roster && !snapshot.practice ? { roster: c.roster.map(name => daytonaDriver(c, name)) } : {}),
    }, 0);
    c.pits.forEach(([enter, exit, from, to], i) => {
      const key = { car, visit: String(i + 1) };
      add('pit.in', key, {}, enter);
      if (!Number.isFinite(exit)) return;
      add('pit.out', key, {}, exit);
      if (from !== to) add('driver.change', key, driver(to), exit);
    });
    c.laps.forEach(([at, lapMs, who, s1, s2, s3, inPit], i) => {
      const key = { car, lap: i + 1 };
      const start = i ? c.laps[i - 1][0] : 0;
      // Splits are printed on a completed lap card. Reconstruct crossing
      // times, but never claim the data was delivered before the card.
      if (s1) add('sector', { ...key, sector: 1 }, { splitMs: s1 }, start + s1, at);
      if (s2) {
        const time = s1 ? start + s1 + s2 : s3 ? at - s3 : null;
        if (time !== null) add('sector', { ...key, sector: 2 }, { splitMs: s2 }, time, at);
      }
      if (s3) add('sector', { ...key, sector: 3 }, { splitMs: s3 }, at);
      const data = { lapMs, inPit: inPit == null ? null : Boolean(inPit) };
      if (snapshot.practice) Object.assign(data, driver(who));
      add('lap', key, data, at);
    });
    if (c.out !== null) add('retirement', { car }, {}, c.out);
  }
  snapshot.flags.forEach(([at, code], i) => {
    add('flag', { id: String(i) }, { state: flags[code] ?? 'unknown' }, at);
  });
  snapshot.rc.forEach(([at, text, cars], i) => {
    if (at <= snapshot.end)
      add('control', { id: String(i) }, { text, cars, phase: daytonaPhase(text) }, at);
  });
  snapshot.weather.forEach(([at, airF, trackF], i) => {
    add('weather', { id: String(i) }, { airF, trackF }, at);
  });
  const results = snapshot.cars.map((c) => ({
    car: c.n, position: c.finish, bestMs: c.best,
    ...(c.status && { status: c.status }), ...(c.adjustment && { adjustmentMs: c.adjustment }),
  }));
  add('classification', {}, { results }, snapshot.end);

  // Stable sort preserves source order for exact ties (including pit
  // exit before driver change and the last lap before classification).
  queue.sort((a, b) => a.receivedAt - b.receivedAt || a.at - b.at);
  let seq = 0;
  for (const e of queue) {
    e.seq = ++seq;
    yield e;
  }
}
if (typeof module !== 'undefined') module.exports = { daytonaEvents, daytonaSession, sessionId };
