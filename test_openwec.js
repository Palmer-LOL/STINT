// Synthetic contract tests. The default run needs no archive, key or network.
'use strict';
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const adapter = require('./openwec.js');
const { compare, compareLaps, verifyField } = require('./compare_openwec.js');
const { source } = require('./openwec_source.js');
const { RaceFeed } = require('./events.js');
const { BroadcastSession } = require('./broadcast.js');

const row = { car_number: '04', position: 1, car_class: 'A', team: 'Test', vehicle: 'GT',
  laps_completed: 2, fl_lap_number: 2, fl_time_s: 58.25, total_time_s: 1,
  drivers: [{ slot: 1, id: 27, first_name: 'Ana', last_name: 'Jones' },
    { slot: 2, id: 33, first_name: 'Bea', last_name: 'Lee' }] };
const other = { ...row, car_number: '4', position: 2 };
const single = adapter.results([row])[0];
const entries = adapter.results([other, row, { ...row, drivers: row.drivers.slice().reverse() }]);
assert.deepEqual(entries.map((r) => r.car), ['04', '4']);
assert.throws(() => adapter.results([{ ...row, car_number: 4 }]), /string car/);
assert.throws(() => adapter.results([row, { ...row, laps_completed: 1 }]), /conflicting/);
assert.throws(() => adapter.results({ results: [row] }), /unpaginated/);
assert.throws(() => adapter.classification(entries.slice(1), 'test', 1, 2), /classification/);
const first = { car_number: '04', driver_name: 'Bea LEE', lap_number: 1, lap_time_s: 61.125,
  elapsed_raw: '1:01.125', hour_raw: '23:59:31.125', s1_s: 15.125, s2_s: 20, s3_s: 26,
  crossing_finish_in_pit: true, flag_at_fl: 'FCY' };
const last = { car_number: '04', driver_name: 'Ana Jones', lap_number: 2, lap_time_s: 58.25,
  elapsed_raw: '1:59.375', hour_raw: '00:00:29.375', s3_s: 23.25, pit_time_s: 9 };
const timing = adapter.laps([last, first, { ...first }], '04');
assert.equal(timing.records.length, 2);
assert.equal(timing.localStartMs, 86310000);
assert.throws(() => adapter.laps([last], '04'), /missing lap/);
assert.throws(() => adapter.laps([first], '4'), /wrong car/);
assert.throws(() => adapter.laps([first, { ...first, driver_name: 'X' }], '04'), /conflicting/);
assert.throws(() => adapter.laps([first, { ...last, lap_time_s: 65 }], '04'), /inconsistent/);
assert.throws(() => adapter.laps([{ ...first, elapsed_raw: null, lap_time_s: null }], '04'), /inconsistent/);
assert.throws(() => adapter.laps([first, { ...last, hour_raw: '04:00:00.000' }], '04'), /drift/);
assert.deepEqual(adapter.laps([], '04').records, []);
const unknown = adapter.laps([{ ...first, driver_name: null, lap_time_s: null }], '04');
assert.equal(unknown.records[0].duration, 61125);
assert.equal(unknown.records[0].derived, 'lapTime');
assert.throws(() => adapter.lapEvents('test', entries[1], timing), /mismatched/);
assert.equal(adapter.lapEvents('test', single, unknown).at(-1).data.driver, 'Unknown driver');
const stint = { car_number: '04', stint_number: 1, start_lap: 1, end_lap: 1, lap_count: 1 };
assert.equal(adapter.inferredStints([stint, stint], '04').length, 1);
assert.throws(() => adapter.inferredStints([{ ...stint, lap_count: 2 }], '04'), /bounds/);

const log = adapter.lapEvents('test', single, timing);
assert.deepEqual(log.map((e) => e.type),
  ['session', 'entry', 'sector', 'sector', 'sector', 'lap', 'sector', 'lap']);
const viewer = new BroadcastSession('test', log, 119375, { delay: 30000, source: 91124 });
const sample = () => viewer.race.board(viewer.time).ids.get('04');
assert.equal(sample().driver, 'Unknown driver');
assert.equal(sample().n, 0);
assert.equal(sample().c.drivers.length, 1);
viewer.advance(1);
assert.equal(sample().driver, 'Bea LEE');
assert.equal(sample().stint, null);
viewer.follow('04', 'id:33');
viewer.advance(58250);
assert.equal(sample().driver, 'Ana Jones');
assert.equal(viewer.race.practice, false);
assert.equal(viewer.noticeCount, 0);
assert.deepEqual(sample().c.handovers, []);
assert.deepEqual(sample().c.pits, []);
assert.deepEqual(sample().last, [119375, 58250, 2, null, null, 23250, null]);
const original = viewer.checkpoint();
const restored = RaceFeed.restore('test', JSON.parse(original).feed);
assert.deepEqual(restored.replay.cars, viewer.race.cars);
viewer.seek(61125);
assert.deepEqual(sample().c.drivers, ['Unknown driver', 'Bea LEE']);
viewer.seek(119375);
assert.equal(viewer.checkpoint(), original);
assert.deepEqual(viewer.race.summary(sample().c, 0, viewer.time).drivers, ['Bea LEE', 'Ana Jones']);

const c = { n: '04', grid: 1, cls: 'A', team: 'Test', model: 'GT', drivers: ['Bea Lee', 'Ana Jones'],
  finish: 1, best: 58250, out: null, pits: [[54000, 73000, 0, 1]],
  laps: [[61125, 61125, 0, 15125, 20000, 26000, 1], [119375, 58250, 1, null, null, 23250, 0]] };
const ref = { version: 1, info: { id: 'ref' }, cars: [c, { ...c, n: '4', grid: 2, finish: 2 }],
  end: 119375, localStart: 86310000, flags: [[0, 'GF']], rc: [], weather: [] };
assert.equal(verifyField(entries.slice(0, 1), ref).verified, false);
assert.equal(verifyField([{ ...single, laps: 1 }, entries[1]], ref).verified, false);
assert.equal(compareLaps([], c).differences, null);
assert.deepEqual(compareLaps(timing.records, c).differences, []);
assert.equal(compareLaps(timing.records, c).unavailable.inPit, 1);

async function test() {
  const api = {
    daytona: async () => [{ id: 1 }, { id: 2 }, { id: 3 }],
    results: async (id) => id === 1 ? [] : [row, other],
    laps: async () => null, stints: async () => null,
  };
  const report = await compare(api, ref, '04');
  assert.deepEqual(report.verifiedIds, [2, 3]);
  assert.equal(report.openwec.elapsedMatches, false);
  assert.equal(report.openwec.releaseMs, ref.end);
  assert.equal(report.sessions[0].coverage.laps, null);
  assert.equal(report.sessions[0].comparison.missing, 2);
  assert.equal(report.sessions[1].counts.minutesOnly, 2);
  await assert.rejects(compare({ ...api,
    results: async (id) => [{ ...row, team: String(id) }, other] }, ref, '04'), /Conflicting candidate/);

  const dir = mkdtempSync(join(tmpdir(), 'stint-test-'));
  try {
    const request = async (url) => url.endsWith('/laps/04') ?
      { status: 404, json: async () => ({ detail: 'No laps found for car 04 in session 1.' }) } : { status: 429 };
    const net = source(dir, true, request);
    await assert.rejects(source(dir).laps(1, '04'), /No local record/);
    assert.equal(await net.laps(1, '04'), null);
    assert.equal(await source(dir).laps(1, '04'), null);
    await assert.rejects(net.laps(1, '4'), /HTTP 429/);
    await assert.rejects(source(dir).laps(1, '4'), /No local record/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log('PASS OpenWEC identity, duplicates, classification, clocks, missing data, delay, driver observations, rewind and recovery');
}
test().catch((e) => { console.error(e); process.exitCode = 1; });
