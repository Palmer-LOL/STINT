// A replayable source clock, independent of the viewer's playback loop. Its
// delivery schedule is fixed by the archive, so no background timer, socket
// or copy of the timing log is needed to span a closed browser.
const AwaySession = typeof module === 'undefined' ? BroadcastSession : require('./broadcast.js').BroadcastSession;
const deliveredCount = typeof module === 'undefined' ? countAt : require('./engine.js').countAt;
class AwayFeed {
  static leave(session, viewer, log, rate = 1, now = Date.now()) {
    if (viewer.disconnected || viewer.buffering || viewer.finished || viewer.reviewing)
      throw new Error('Start from the current broadcast');
    return { version: 1, session, source: viewer.source, delay: viewer.delay,
      time: viewer.time, offset: viewer.offset, rate, since: now, length: log.length };
  }
  constructor(session, log, end, anchor) {
    if (anchor?.version !== 1 || anchor.session !== session || ![1, 60, 900].includes(anchor.rate) ||
        ![anchor.source, anchor.delay, anchor.time, anchor.offset, anchor.since, end]
          .every(x => Number.isSafeInteger(x) && x >= 0) ||
        anchor.length !== log.length || anchor.time >= end || anchor.time !== anchor.source - anchor.delay ||
        anchor.offset !== deliveredCount(log, anchor.time, 'receivedAt') ||
        log[0]?.session !== session || log[deliveredCount(log, end, 'receivedAt') - 1]?.receivedAt !== end)
      throw new Error('History does not match the saved broadcast');
    this.anchor = { ...anchor };
    this.log = log;
    this.end = end;
  }
  through(now = Date.now()) {
    const { time, rate, since } = this.anchor;
    if (!Number.isSafeInteger(now) || now < since) throw new Error('Device clock moved backwards');
    return Math.min(this.end, time + (now - since) * rate);
  }
  batch(now = Date.now()) {
    const { session, delay, offset } = this.anchor;
    const through = this.through(now);
    const to = deliveredCount(this.log, through, 'receivedAt');
    // Repeat the last committed packet so the receiver can check continuity.
    const packets = [];
    for (let i = Math.max(1, offset); i <= to; i++)
      packets.push({ offset: i, event: this.log[i - 1] });
    return { session, source: through + delay, through, to, packets };
  }
  resume(previous, now = Date.now(), batch = this.batch(now)) {
    const { session, source, time, delay, offset } = this.anchor;
    if (previous.time !== time || previous.source !== source || previous.delay !== delay ||
        previous.offset !== offset || batch.through !== this.through(now) ||
        batch.source !== batch.through + delay || batch.to !== deliveredCount(this.log, batch.through, 'receivedAt'))
      throw new Error('Invalid return boundary');
    // Only commit a complete, validated page. The archive reconstructs the
    // checkpoint on reload. The serialized checkpoint stays in memory.
    const viewer = AwaySession.recover(session, this.log, this.end, previous.checkpoint(), batch);
    const old = previous.state().watch;
    const visits = viewer.summarizeNotices(old?.pending ?? []);
    const recap = { start: time, end: viewer.time, visits,
      watch: old && { car: old.car, id: old.id } };
    return { viewer, recap };
  }
}
if (typeof module !== 'undefined') module.exports = { AwayFeed };
