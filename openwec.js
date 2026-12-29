// Pure adapter for OpenWEC v1. No endpoint access or provider logic in the viewer.
'use strict';
const { readEvent } = require('./events.js');
const DAY = 86400000;
const UNKNOWN = { driverId: 'unknown', driver: 'Unknown driver' };

function check(ok, reason) {
  if (!ok) throw new TypeError('OpenWEC: ' + reason);
}
function number(value) {
  check(typeof value === 'string' && /^[A-Za-z0-9-]+$/.test(value), 'expected a string car number');
  return value;
}
function integer(value, min = 1) {
  check(Number.isSafeInteger(value) && value >= min, 'invalid count or index');
  return value;
}
function ms(value) {
  if (value == null) return null;
  const n = Math.round(value * 1000);
  check(typeof value === 'number' && value >= 0 && Number.isSafeInteger(n), 'invalid seconds');
  return n;
}
function clock(value) {
  if (value == null || value === '') return null;
  check(typeof value === 'string', 'expected a timing string');
  const m = /^(?:(\d+):)?(\d+):([0-5]\d)(?:\.(\d{1,3}))?$/.exec(value);
  check(m && (m[1] == null || +m[2] < 60), 'invalid timing clock');
  return integer(((+(m[1] ?? 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 +
    Number((m[4] ?? '').padEnd(3, '0')), 0);
}
function text(value) {
  if (value == null) return null;
  check(typeof value === 'string', 'invalid text field');
  return value.trim().replace(/\s+/g, ' ') || null;
}
function nameKey(name) {
  return text(name)?.normalize('NFC').toLowerCase();
}

// Deduplicate only equivalent facts. Never coerce "04" to "4", take the last
// conflicting copy, or mix two competitive entries sharing a car number.
function unique(rows, key, label) {
  const records = new Map();
  for (const row of rows) {
    const id = row[key];
    if (records.has(id)) {
      check(JSON.stringify(records.get(id)) === JSON.stringify(row), 'conflicting ' + label + ' ' + id);
    } else records.set(id, row);
  }
  return [...records.values()];
}
function results(rows) {
  check(Array.isArray(rows), 'expected the unpaginated results array');
  return unique(rows.map((r) => {
    const drivers = (r.drivers ?? []).map((d) => ({
      slot: integer(d.slot), id: d.id == null ? null : integer(d.id),
      name: text([text(d.first_name), text(d.last_name)].filter(Boolean).join(' ')),
    })).sort((a, b) => a.slot - b.slot);
    return {
      car: number(r.car_number), cls: text(r.car_class), team: text(r.team), vehicle: text(r.vehicle),
      position: r.position == null ? null : integer(r.position),
      laps: r.laps_completed == null ? null : integer(r.laps_completed, 0),
      bestMs: ms(r.fl_time_s), bestLap: r.fl_lap_number == null ? null : integer(r.fl_lap_number),
      reportedTotalMs: ms(r.total_time_s), status: text(r.status),
      drivers: unique(drivers, 'slot', 'driver slot'),
    };
  }), 'car', 'entry').sort((a, b) => a.position - b.position);
}

// Caller supplies a verified session identity and release boundary. Never derive
// timing, grid, starting driver, pit visits or retirement from final results.
function classification(entries, session, seq, end) {
  const data = { results: entries.map(({ car, position, bestMs }) => ({ car, position, bestMs })) };
  return readEvent({ v: 1, session, seq, receivedAt: end, at: end, rev: 1, type: 'classification', key: {}, data });
}

function laps(rows, car) {
  check(Array.isArray(rows), 'expected a single-car lap array');
  const records = unique(rows.map((row) => {
    check(number(row.car_number) === car, 'wrong car in lap records');
    const inPit = row.crossing_finish_in_pit ?? null;
    check(inPit === null || typeof inPit === 'boolean', 'invalid pit crossing');
    return {
      lap: integer(row.lap_number), at: clock(row.elapsed_raw), hour: clock(row.hour_raw),
      duration: ms(row.lap_time_s), splits: [ms(row.s1_s), ms(row.s2_s), ms(row.s3_s)],
      driver: text(row.driver_name), inPit,
    };
  }), 'lap', 'lap').sort((a, b) => a.lap - b.lap);
  let prior = 0, localStartMs = null;
  for (const [i, r] of records.entries()) {
    check(r.lap === i + 1, 'missing lap ' + (i + 1));
    // The provider can omit one clock. Only use a contiguous timed prefix.
    if (r.at == null && r.duration != null) {
      r.at = prior + r.duration;
      r.derived = 'elapsed';
    }
    if (r.duration == null && r.at != null) {
      r.duration = r.at - prior;
      r.derived = 'lapTime';
    }
    check(Number.isSafeInteger(r.at) && r.at > prior && r.duration > 0 &&
      Math.abs(r.at - prior - r.duration) <= 1, 'inconsistent timing on lap ' + r.lap);
    if (r.hour != null) {
      const start = ((r.hour - r.at) % DAY + DAY) % DAY;
      localStartMs ??= start;
      const delta = Math.abs(localStartMs - start);
      check(Math.min(delta, DAY - delta) <= 1, 'local clock drift on lap ' + r.lap);
    }
    prior = r.at;
  }
  return { car, records, localStartMs };
}

function observedDriver(entry, name) {
  if (!name) return UNKNOWN;
  const key = nameKey(name);
  const matches = entry.drivers.filter((d) => nameKey(d.name) === key);
  check(matches.length <= 1, 'ambiguous driver name on #' + entry.car);
  const id = matches[0]?.id;
  return { driverId: id == null ? 'name:' + key : 'id:' + id, driver: name };
}

// Isolated single-car observation stream. Grid 1 is its only display slot.
// Neither a roster slot nor an inferred stint proves who started the race.
function lapEvents(session, entry, timing) {
  const { records, localStartMs } = timing;
  if (!records.length) return [];
  check(timing.car === entry.car, 'mismatched entry and lap data');
  check(localStartMs != null, 'missing local start clock');
  const events = [];
  function emit(type, key, data, at = 0, receivedAt = at) {
    events.push(readEvent({ v: 1, session, seq: events.length + 1, receivedAt,
      at, rev: 1, type, key, data }));
  }
  emit('session', {}, { localStartMs, driverTiming: 'lap' });
  const { car } = entry;
  emit('entry', { car }, { class: entry.cls, team: entry.team, model: entry.vehicle, grid: 1, ...UNKNOWN });
  let prior = 0;
  for (const { lap, at, duration, splits, inPit, driver } of records) {
    const [s1, s2, s3] = splits;
    const times = [s1 && prior + s1, s1 && s2 ? prior + s1 + s2 : s3 ? at - s3 : null, at];
    for (const [i, splitMs] of splits.entries()) {
      if (!splitMs || times[i] == null) continue;
      check(times[i] >= prior && times[i] <= at, 'invalid sector time on lap ' + lap);
      emit('sector', { car, lap, sector: i + 1 }, { splitMs }, times[i], at);
    }
    emit('lap', { car, lap }, { lapMs: duration, inPit, ...observedDriver(entry, driver) }, at);
    prior = at;
  }
  return events;
}

// Analysis only. These intervals never produce pit.in, pit.out or driver.change.
function inferredStints(rows, car) {
  check(Array.isArray(rows), 'expected a stint array');
  return unique(rows.map((r) => {
    check(number(r.car_number) === car, 'wrong car in stints');
    const start = integer(r.start_lap), end = integer(r.end_lap);
    check(end - start + 1 === integer(r.lap_count), 'inconsistent stint bounds');
    return { stint: integer(r.stint_number), start, end };
  }), 'stint', 'stint').sort((a, b) => a.stint - b.stint);
}

module.exports = { results, classification, laps, lapEvents, inferredStints, nameKey, number };
