// Historical cross-check. Keep source measurements separate from the reference.
'use strict';
const adapter = require('./openwec.js');
const { daytonaEvents } = require('./daytona.js');
const { RaceFeed } = require('./events.js');

function verifyField(entries, snapshot) {
  const cars = new Map(snapshot.cars.map((c) => [c.n, c]));
  const counts = { identity: 0, position: 0, laps: 0, best: 0, bestLap: 0, elapsed: 0, minutesOnly: 0 };
  for (const row of entries) {
    const c = cars.get(row.car);
    if (!c) continue;
    if (row.cls === c.cls) counts.identity++;
    if (row.position === c.finish) counts.position++;
    if (row.laps === c.laps.length) counts.laps++;
    if (row.bestMs === c.best) counts.best++;
    if (c.best == null ? row.bestLap == null : c.laps[row.bestLap - 1]?.[1] === c.best) counts.bestLap++;
    if (c.laps.length && row.reportedTotalMs != null) {
      const total = c.laps.at(-1)[0] + (c.adjustment ?? 0);
      if (total === row.reportedTotalMs) counts.elapsed++;
      else if (row.reportedTotalMs === Math.floor(total / 60000) * 1000) counts.minutesOnly++;
    }
  }
  // A support race or practice can share a car number. A title, time or one
  // matching result is insufficient to admit a misfiled classification.
  const verified = cars.size > 0 && entries.length === cars.size &&
    ['identity', 'position', 'laps', 'best', 'bestLap'].every((k) => counts[k] === cars.size);
  return { verified, size: entries.length, counts };
}

function compareLaps(records, c) {
  const differences = [], unavailable = {};
  const columns = ['elapsed', 'lapTime', 'driver', 's1', 's2', 's3', 'inPit'];
  for (const r of records) {
    const lap = c.laps[r.lap - 1];
    if (!lap) { differences.push({ lap: r.lap, fields: ['extra'] }); continue; }
    const a = [r.at, r.duration, adapter.nameKey(r.driver), ...r.splits, r.inPit];
    const b = [lap[0], lap[1], adapter.nameKey(c.drivers[lap[2]]), ...lap.slice(3, 6),
      lap[6] == null ? null : Boolean(lap[6])];
    const fields = columns.filter((key, i) => {
      if (r.derived !== key && a[i] != null && b[i] != null) return a[i] !== b[i];
      unavailable[key] = (unavailable[key] ?? 0) + 1;
      return false;
    });
    if (fields.length) differences.push({ lap: r.lap, fields });
  }
  return { observed: records.length, expected: c.laps.length, missing: Math.max(0, c.laps.length - records.length),
    unavailable, differences: records.length ? differences : null };
}

function verifyProjection(entries, snapshot) {
  // Run in isolation. The reference supplies the grid and the timed events.
  // Substitute only the candidate classification at the simulation boundary.
  const id = snapshot.info.id;
  const feed = new RaceFeed(id);
  for (const e of daytonaEvents(snapshot)) {
    feed.ingest(e.type === 'classification' ? adapter.classification(entries, id, e.seq, snapshot.end) : e);
  }
  if (feed.replay.officialAt !== snapshot.end) throw new Error('Incomplete classification');
  const board = feed.replay.board(snapshot.end);
  for (const row of entries) {
    const s = board.ids.get(row.car);
    if (s.overall !== row.position || s.c.best !== row.bestMs || s.n !== row.laps)
      throw new Error('STINT classification mismatch on #' + row.car);
  }
}

// Public single-car endpoints. Only a recognised no-data response becomes
// unavailable. Failures such as a 403 or a timeout must surface to the caller.
async function observations(api, id, car) {
  const cards = await api.laps(id, car);
  const stints = await api.stints(id, car);
  const timing = adapter.laps(cards ?? [], car);
  const inferred = adapter.inferredStints(stints ?? [], car);
  return { timing, inferred, coverage: {
    laps: cards === null ? null : timing.records.length,
    inferredStints: stints === null ? null : inferred.length,
  } };
}

async function compare(api, snapshot, car) {
  const c = snapshot.cars.find((v) => v.n === car);
  if (!c) throw new Error('Unknown reference car #' + car);
  const candidates = await api.daytona(snapshot.info);
  const report = { reference: snapshot.info.id, car, official: {
    position: c.finish, classPosition: 1 + snapshot.cars.filter((v) => v.cls === c.cls && v.finish < c.finish).length,
    laps: c.laps.length, bestMs: c.best, elapsedMs: c.laps.length ? c.laps.at(-1)[0] + (c.adjustment ?? 0) : null,
    driversObserved: c.drivers, handovers: c.pits.filter(([, b, u, v]) => b != null && u !== v).length,
  }, sessions: [], verifiedIds: [] };
  let accepted;
  for (const session of candidates) {
    const { id, imsa_series: label, raw_id: raw } = session;
    const rows = await api.results(id);
    const entries = adapter.results(rows);
    const field = verifyField(entries, snapshot);
    const record = { id, label, raw, duplicateRows: rows.length - entries.length, ...field };
    report.sessions.push(record);
    if (session === candidates[0] || field.verified) {
      const { timing, coverage } = await observations(api, id, car);
      record.coverage = coverage;
      // Keep each source's lap coverage separate, including duplicate result sets.
      record.comparison = compareLaps(timing.records, c);
    }
    if (!field.verified) continue;
    if (accepted && JSON.stringify(entries) !== JSON.stringify(accepted))
      throw new Error('Conflicting candidate classifications, check session identities');
    accepted = entries;
    report.verifiedIds.push(id);
  }
  if (!accepted) return report;
  verifyProjection(accepted, snapshot);
  const row = accepted.find((r) => r.car === car);
  const roster = row.drivers.map((d) => d.name);
  const names = (list) => list.map(adapter.nameKey).sort();
  report.openwec = {
    position: row.position, classPosition: 1 + accepted.filter((r) => r.cls === row.cls && r.position < row.position).length,
    laps: row.laps, bestMs: row.bestMs, bestLap: row.bestLap, reportedTotalMs: row.reportedTotalMs,
    elapsedMatches: row.reportedTotalMs != null && row.reportedTotalMs === report.official.elapsedMs,
    roster, sameDrivers: JSON.stringify(names(roster)) === JSON.stringify(names(c.drivers)),
    teamMatches: row.team === c.team, vehicleMatches: row.vehicle === c.model,
    releaseMs: snapshot.end,
  };
  return report;
}

module.exports = { compare, verifyField, compareLaps, observations };
