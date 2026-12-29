// Offline transport rehearsal. Offsets are one-based delivery positions.
// Provider sequence numbers can have gaps, even on an intact connection.
const RecoverySession = typeof module === 'undefined' ? BroadcastSession : require('./broadcast.js').BroadcastSession;

function handoverCut(log, car, visit) {
  const i = log.findIndex((e) => e.type === 'driver.change' && e.key.car === car &&
    (visit === undefined || e.key.visit === visit));
  const change = log[i], exit = log[i - 1];
  if (!exit || exit.type !== 'pit.out' || exit.key.car !== car || exit.key.visit !== change.key.visit ||
      exit.at !== change.at || exit.receivedAt !== change.receivedAt)
    throw new Error('Expected consecutive exit and change packets');
  return { at: change.receivedAt, exitOffset: i, car };
}

// Receive the exit, then lose the link before the change. Only complete
// timestamp groups can be published. Keep the partial group for the retry.
function dropHandover(view, log, cut, staleMs = 60000) {
  if (view.source !== cut.at - 1 || view.reviewing) throw new Error('Wrong drop point');
  let complete = cut.exitOffset - 1;
  while (complete && log[complete - 1].receivedAt === cut.at) complete--;
  const staged = log.slice(complete, cut.exitOffset).map((event, i) =>
    ({ offset: complete + i + 1, event }));
  view.disconnect(complete);
  view.advance(view.delay);
  if (view.offset !== complete || view.time !== cut.at - 1) throw new Error('Incomplete delay buffer');
  const wire = view.checkpoint();
  view.advance(staleMs);
  return { wire, staged };
}

// The sender advertises the inclusive last offset independently of the
// packet list. Retry the boundary, the buffered exit and the change itself.
function backfill(session, log, end, view, drop) {
  const through = Math.min(end, view.source - view.delay);
  const packets = [];
  let to = view.offset;
  if (to) packets.push({ offset: to, event: log[to - 1] });
  packets.push(...drop.staged);
  while (to < log.length && log[to].receivedAt <= through) {
    const event = log[to++];
    packets.push({ offset: to, event });
    if (to === drop.staged.at(-1).offset + 1) packets.push({ offset: to, event });
  }
  return { session, source: view.source, through, to, packets };
}

// Run in isolation so the viewer's clock, watch, mark and storage stay intact.
function rehearseHandover(session, log, end, delay, car) {
  const cut = handoverCut(log, car);
  const state = { source: cut.at - 1, delay };
  const stalled = new RecoverySession(session, log, end, state);
  const id = stalled.race.byNum.get(cut.car).driverIds[0];
  stalled.follow(cut.car, id);
  const drop = dropHandover(stalled, log, cut);
  return {
    stalled,
    reconnect(omitChange = false) {
      const batch = backfill(session, log, end, stalled, drop);
      if (omitChange)
        batch.packets = batch.packets.filter((p) => p.offset !== cut.exitOffset + 1);
      const resumed = RecoverySession.recover(session, log, end, drop.wire, batch);
      const control = new RecoverySession(session, log, end, state);
      control.follow(cut.car, id);
      control.advance(stalled.source - state.source);
      if (resumed.checkpoint() !== control.checkpoint() || resumed.noticeCount !== 1 ||
          JSON.stringify(resumed.race.cars) !== JSON.stringify(control.race.cars) ||
          JSON.stringify(resumed.race.rc) !== JSON.stringify(control.race.rc))
        throw new Error('Recovery did not match the uninterrupted session');
      return resumed;
    },
  };
}

if (typeof module !== 'undefined')
  module.exports = { handoverCut, dropHandover, backfill, rehearseHandover };
