// STINT event format v1. See docs/events.md. No timing-provider or transport code.
const feedEngine = typeof module === 'undefined' ? { Replay, countAt } : require('./engine.js');

// Decode only named fields into new objects in a fixed order. This also makes
// a redelivery independent of the order in which JSON properties were sent.
function field(ok, name) {
  return (x) => {
    if (!ok(x)) throw new TypeError('Expected ' + name);
    return x;
  };
}
const textField = field((x) => typeof x === 'string' && x.trim().length > 0, 'nonempty text');
const idField = field((x) => typeof x === 'string' && x.length && x.trim() === x, 'string ID');
const msField = field((x) => Number.isSafeInteger(x) && x >= 0, 'nonnegative integer');
const positive = field((x) => Number.isSafeInteger(x) && x > 0, 'positive integer');
const oneOf = (...values) => field((x) => values.includes(x), values.join(' or '));
const listOf = (decode) => (xs) => {
  if (!Array.isArray(xs)) throw new TypeError('Expected array');
  return Array.from(xs, decode);
};
function shape(fields) {
  const keys = Object.keys(fields);
  return (x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).length !== keys.length)
      throw new TypeError('Expected fields [' + keys.join(', ') + ']');
    const out = {};
    for (const k of keys) {
      if (!Object.hasOwn(x, k)) throw new TypeError('Missing ' + k);
      out[k] = fields[k](x[k]);
    }
    return out;
  };
}
const resultList = listOf(shape({
  car: idField, position: positive, bestMs: (x) => x === null ? null : positive(x),
}));
function classification(xs) {
  const rows = resultList(xs);
  if (!rows.length || new Set(rows.map((x) => x.car)).size !== rows.length ||
      new Set(rows.map((x) => x.position)).size !== rows.length ||
      rows.some((x) => x.position > rows.length))
    throw new TypeError('Expected a complete classification with unique cars and positions');
  return rows;
}

const forCar = shape({ car: idField });
const forVisit = shape({ car: idField, visit: idField });
const forReport = shape({ id: idField });
const empty = shape({});
const driverFields = { driverId: idField, driver: textField };
const temperature = field(Number.isFinite, 'temperature');
const eventTypes = {
  session: [empty, shape({ localStartMs: field((x) => msField(x) < 86400000, 'local time') })],
  entry: [forCar, shape({
    class: idField, grid: positive, team: textField, model: textField, ...driverFields,
  })],
  lap: [shape({ car: idField, lap: positive }), shape({ lapMs: positive, inPit: oneOf(true, false, null) })],
  sector: [shape({ car: idField, lap: positive, sector: oneOf(1, 2, 3) }), shape({ splitMs: positive })],
  'pit.in': [forVisit, empty],
  'pit.out': [forVisit, empty],
  'driver.change': [forVisit, shape(driverFields)],
  flag: [forReport, shape({ state: oneOf('green', 'full-course-yellow', 'red', 'checkered', 'unknown') })],
  control: [forReport, shape({
    text: textField, cars: listOf(idField), phase: oneOf(null, 'pass-around', 'final-wave-by', 'end'),
  })],
  retirement: [forCar, empty],
  weather: [forReport, shape({ airF: temperature, trackF: temperature })],
  classification: [empty, shape({ results: classification })],
};
const envelope = shape({
  v: oneOf(1), session: idField, seq: positive, receivedAt: msField, at: msField,
  rev: positive, type: idField, key: (x) => x, data: (x) => x,
});
function readEvent(input) {
  const e = envelope(input);
  if (!Object.hasOwn(eventTypes, e.type)) throw new TypeError('Unknown event type');
  if (e.receivedAt < e.at || (['session', 'entry'].includes(e.type) && e.at !== 0))
    throw new TypeError('Invalid event time');
  const [key, data] = eventTypes[e.type];
  e.key = key(e.key);
  e.data = e.data === null ? null : data(e.data);
  return e;
}

const flagCodes = {
  green: 'GF', 'full-course-yellow': 'FCY', checkered: 'FF', red: 'RED', unknown: 'UNKNOWN',
};
function chronological(a, b) {
  return a.at - b.at || a.seq - b.seq;
}
function bucket(map, id, make) {
  if (!map.has(id)) map.set(id, make());
  return map.get(id);
}

// A feed owns one session. Its Replay is a mutable view of the delivered
// prefix. Never advance it beyond the viewing clock. A simulator can retain
// a short undo log to avoid replaying an entire day for a one-second change.
class RaceFeed {
  #undo;
  #count = 0;

  constructor(session, undoSize = 0) {
    this.#undo = new Array(undoSize);
    this.session = idField(session);
    this.seq = 0;
    this.latest = new Map();
    this.entries = new Map();
    this.reports = { flag: new Map(), control: new Map(), weather: new Map() };
    this.replay = new feedEngine.Replay({
      version: 1, localStart: 0, end: 0, officialAt: Infinity,
      cars: [], flags: [], weather: [], rc: [],
    });
  }
  advanceTo(t) {
    if (msField(t) < this.replay.end) throw new RangeError('Cannot rewind a feed');
    this.replay.end = t;
  }
  ingest(input) {
    const e = readEvent(input);
    if (e.session !== this.session) throw new TypeError('Wrong session');
    const id = JSON.stringify([e.type, e.key]);
    const old = this.latest.get(id);
    if (e.rev === old?.rev &&
        (e.at !== old.at || JSON.stringify(e.data) !== JSON.stringify(old.data)))
      throw new Error('Conflicting event revision');
    if (e.seq <= this.seq) {
      if (old && e.rev <= old.rev) return false;
      throw new RangeError('Out-of-order delivery sequence');
    }
    const priorTime = this.replay.end;
    this.advanceTo(e.receivedAt);
    const changed = !old || e.rev > old.rev;
    if (this.#undo.length) {
      this.#undo[this.#count++ % this.#undo.length] = {
        id, old, e, changed, priorSeq: this.seq, priorTime,
      };
    }
    this.seq = e.seq;
    if (!changed) return false;
    this.latest.set(id, e); // Retain withdrawals to suppress stale resends.
    this.apply(e, old);
    return true;
  }
  // Reverse whole deliveries, including corrections and withdrawals. If the
  // boundary is outside the retained window leave the view untouched.
  rewindTo(time) {
    if (msField(time) > this.replay.end || !this.#undo.length) return false;
    const changes = [];
    for (let n = this.#count; n > 0; n--) {
      if (changes.length === this.#undo.length) return false;
      const item = this.#undo[(n - 1) % this.#undo.length];
      if (!item) return false;
      if (item.e.receivedAt <= time) break;
      changes.push(item);
      if (item.priorTime <= time) break;
    }
    for (const { e, id, old, changed, priorSeq } of changes) {
      this.#undo[--this.#count % this.#undo.length] = undefined;
      this.seq = priorSeq;
      if (!changed) continue;
      if (old) this.latest.set(id, old);
      else this.latest.delete(id);
      this.apply(old ?? { ...e, data: null }, e);
    }
    this.replay.end = time;
    return true;
  }
  apply(e, old) {
    const { type, key, data } = e;
    const race = this.replay;
    if (type === 'session') {
      race.localStart = data?.localStartMs ?? 0;
    } else if (type === 'classification') {
      this.results = data && e;
      this.rank();
    } else if (Object.hasOwn(this.reports, type)) {
      this.report(e, old);
    } else {
      const car = bucket(this.entries, key.car, () => ({ laps: new Map(), visits: new Map() }));
      const fact = data && e;
      if (type === 'entry') {
        car.entry = fact;
        if (data) {
          const c = { n: key.car, cls: data.class, grid: data.grid, team: data.team,
            model: data.model, laps: [] };
          race.byNum.set(c.n, c);
        } else race.byNum.delete(key.car);
        race.cars = [...race.byNum.values()].sort((a, b) => a.grid - b.grid);
        this.rebuild(key.car, car);
        race.refreshGrid();
        this.rank();
      } else if (type === 'lap' || type === 'sector') {
        const row = bucket(car.laps, key.lap, () => ({ splits: [null, null, null] }));
        const c = race.byNum.get(key.car);
        if (type === 'sector') {
          const value = data?.splitMs ?? null;
          row.splits[key.sector - 1] = value;
          const lap = c?.laps[key.lap - 1];
          if (lap) lap[2 + key.sector] = value;
        } else {
          row.crossing = fact;
          if (c) {
            // Only a correction can require replacing an already scored suffix.
            if (key.lap <= c.laps.length) c.laps.length = key.lap - 1;
            this.appendLaps(c, car);
          }
        }
      } else {
        if (type === 'retirement') car.retirement = fact;
        else bucket(car.visits, key.visit, () => ({}))[type] = fact;
        this.rebuild(key.car, car);
      }
    }
  }
  // A real-time sector can be visible while the lap is still in progress.
  sector(car, lap, sector) {
    const key = eventTypes.sector[0]({ car, lap, sector });
    const e = this.latest.get(JSON.stringify(['sector', key]));
    return e?.data ? { at: e.at, receivedAt: e.receivedAt, splitMs: e.data.splitMs } : null;
  }
  // A lap counter cannot jump over missing crossings. Split reports can
  // precede or follow their lap and never advance it by themselves.
  appendLaps(c, car) {
    const race = this.replay;
    for (;;) {
      const row = car.laps.get(c.laps.length + 1);
      const lap = row?.crossing;
      if (!lap || lap.at <= (c.laps.at(-1)?.[0] ?? 0)) break;
      const who = c.runs[feedEngine.countAt(c.runs, lap.at) - 1][2];
      const inPit = lap.data.inPit === null ? null : Number(lap.data.inPit);
      c.laps.push([lap.at, lap.data.lapMs, who, ...row.splits, inPit]);
    }
    c.runs.at(-1)[1] = race.runEnd(c);
    race.traces?.delete(c.cls);
  }
  // Rejoin a single car's visits on an entry, change, exit or correction.
  // A visit stays open until a matching exit arrives, even across a reconnect.
  rebuild(number, car) {
    const race = this.replay;
    const c = race.byNum.get(number);
    if (!c) return;
    c.out = car.retirement?.at ?? null;
    c.pits = [];
    c.handovers = [];
    c.drivers = [];
    c.driverIds = [];
    function driver({ driverId, driver }) {
      const i = c.driverIds.indexOf(driverId);
      if (i !== -1) return i;
      c.drivers.push(driver);
      return c.driverIds.push(driverId) - 1;
    }
    let who = driver(car.entry.data);
    const visits = [...car.visits.values()].filter((x) => x['pit.in'])
      .sort((a, b) => chronological(a['pit.in'], b['pit.in']));
    for (const visit of visits) {
      const enter = visit['pit.in'].at;
      if (enter < (c.pits.at(-1)?.[1] ?? 0)) continue;
      const exit = visit['pit.out']?.at;
      if (!(exit > enter)) {
        c.pits.push([enter, Infinity, who, null]);
        break;
      }
      const change = visit['driver.change'];
      const next = change?.at === exit ? driver(change.data) : who;
      if (who !== next) {
        c.handovers.push({
          visit: change.key.visit,
          at: exit,
          receivedAt: Math.max(visit['pit.in'].receivedAt, visit['pit.out'].receivedAt, change.receivedAt),
          from: c.driverIds[who], to: c.driverIds[next],
          before: c.drivers[who], after: c.drivers[next],
        });
      }
      c.pits.push([enter, exit, who, next]);
      who = next;
    }
    race.refreshCar(c);
    // A late handover can change driver attribution on already scored laps.
    if (!c.laps.length) this.appendLaps(c, car);
    else for (const lap of c.laps) lap[2] = c.runs[feedEngine.countAt(c.runs, lap[0]) - 1][2];
  }
  report(e, old) {
    const race = this.replay;
    const index = this.reports[e.type];
    if (e.data) index.set(e.key.id, e);
    else index.delete(e.key.id);
    // In-order messages and weather observations are append-only. Reorder
    // a channel only when an older report is received or revised.
    if (!old && e.data && e.type === 'control' && e.at >= (race.rc.at(-1)?.[0] ?? 0)) {
      const row = [e.at, e.data.text, e.data.cars, e.data.phase];
      race.rc.push(row);
      for (const c of race.cars) if (e.data.cars.includes(c.n)) c.journal.push(row);
      return;
    }
    if (!old && e.data && e.type === 'weather' && e.at >= (race.weather.at(-1)?.[0] ?? 0)) {
      race.weather.push([e.at, e.data.airF, e.data.trackF]);
      return;
    }
    const rows = [...index.values()].sort(chronological);
    if (e.type === 'flag') {
      race.flags = rows.map(({ at, data }) => [at, flagCodes[data.state]]);
      race.refreshFlags();
      for (const c of race.cars) race.refreshCar(c);
    } else if (e.type === 'control') {
      race.rc = rows.map(({ at, data }) => [at, data.text, data.cars, data.phase]);
      for (const c of race.cars) c.journal = race.rc.filter((x) => x[2].includes(c.n));
    } else {
      race.weather = rows.map(({ at, data }) => [at, data.airF, data.trackF]);
    }
  }
  rank() {
    const race = this.replay;
    const rows = this.results?.data.results;
    const complete = rows?.length === race.cars.length && rows.every((x) => race.byNum.has(x.car));
    race.officialAt = complete ? this.results.receivedAt : Infinity;
    for (const c of race.cars) {
      const row = complete && rows.find((x) => x.car === c.n);
      c.finish = row?.position ?? null;
      c.best = row?.bestMs ?? null;
    }
    race.traces?.clear();
  }
}
if (typeof module !== 'undefined') module.exports = { RaceFeed, readEvent };
