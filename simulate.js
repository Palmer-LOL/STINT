// Emit local, newline-delimited STINT events. No server, socket or network.
const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { once } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { daytonaEvents } = require('./daytona.js');

async function play(events, speed, deliver, now = () => performance.now(), wait = sleep) {
  if (!Number.isFinite(speed) || speed < 0) throw new RangeError('Invalid playback speed');
  const iterator = events[Symbol.iterator]();
  let next = iterator.next();
  const start = now();
  while (!next.done) {
    const e = next.value;
    // Pace against one clock so processing time doesn't accumulate as drift.
    if (speed) {
      const due = start + e.receivedAt / speed;
      while (due > now()) await wait(Math.min(60000, Math.ceil(due - now())));
    }
    await deliver(e);
    next = iterator.next();
  }
}

async function main(args) {
  const speed = args.length ? Number(args[1]) : 0;
  if (args.length && (args[0] !== '--speed' || args.length !== 2 || !args[1].trim() ||
      !Number.isFinite(speed) || speed < 0))
    throw new Error('Usage: node simulate.js [--speed N] (0 = unpaced, 1 = real time)');
  const snapshot = JSON.parse(gunzipSync(readFileSync(__dirname + '/replay.json.gz')));
  await play(daytonaEvents(snapshot), speed, (e) => {
    if (!process.stdout.write(JSON.stringify(e) + '\n')) return once(process.stdout, 'drain');
  });
}
if (require.main === module) {
  process.stdout.on('error', (err) => {
    if (err.code === 'EPIPE') process.exit(0);
    throw err;
  });
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
module.exports = { play };
