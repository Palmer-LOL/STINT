'use strict';
const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { parseArgs } = require('node:util');
const { once } = require('node:events');
const { source } = require('./openwec_source.js');
const { number, results, laps, lapEvents } = require('./openwec.js');
const { compare, observations } = require('./compare_openwec.js');
const { play } = require('./simulate.js');

async function main() {
  const { values: opts } = parseArgs({ options: {
    snapshot: { type: 'string' }, session: { type: 'string' }, car: { type: 'string' },
    cache: { type: 'string', default: 'raw/openwec' }, download: { type: 'boolean' },
    events: { type: 'boolean' }, speed: { type: 'string' },
  } });
  if (!opts.car || Boolean(opts.snapshot) === Boolean(opts.session) ||
      (opts.events && !opts.session) || (opts.speed && !opts.events))
    throw new Error('Use --car N with --snapshot FILE or --session ID [--events [--speed N]]. Add --download for network reads.');
  const api = source(opts.cache, opts.download);
  const car = number(opts.car);
  if (opts.snapshot) {
    const snapshot = JSON.parse(gunzipSync(readFileSync(opts.snapshot)));
    const report = await compare(api, snapshot, car);
    console.log(JSON.stringify(report, null, 2));
    if (!report.verifiedIds.length) process.exitCode = 2;
    return;
  }
  const id = Number(opts.session);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Invalid session ID');
  const session = await api.session(id);
  const entry = results(await api.results(id)).find((r) => r.car === car);
  if (!opts.events) {
    const { inferred, coverage } = await observations(api, id, car);
    console.log(JSON.stringify({ session, entry: entry ?? null, coverage, inferred }, null, 2));
    return;
  }
  // Playback needs no analytics endpoint or inferred stints.
  const timing = laps((await api.laps(id, car)) ?? [], car);
  if (!timing.records.length) throw new Error('No OpenWEC laps for #' + car + ' in session ' + id);
  if (!entry) throw new Error('Missing entry for #' + car);
  if (entry.laps !== null && timing.records.length !== entry.laps)
    throw new Error('Incomplete car history. Check results and lap coverage.');
  const stream = lapEvents('openwec-' + id + '-car-' + car, entry, timing);
  await play(stream, Number(opts.speed ?? 0), (e) => {
    if (!process.stdout.write(JSON.stringify(e) + '\n')) return once(process.stdout, 'drain');
  });
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
