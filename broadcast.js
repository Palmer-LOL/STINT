// The viewer receives only the projection at the watched instant. The archive
// supplies a simulated source clock and a repeatable log in delivery order.
const BroadcastFeed = typeof module === 'undefined' ? RaceFeed : require('./events.js').RaceFeed;
const decodePacket = typeof module === 'undefined' ? readEvent : require('./events.js').readEvent;
const maxDelayMs = 24 * 60 * 60 * 1000;
function durationMs(value, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max)
    throw new RangeError('Invalid clock value');
  return value;
}

class BroadcastSession {
  #log;
  #feed;
  #index;
  #baseOffset = 0;
  #session;
  #end;
  #heard;
  #gridOnly;
  #pending = [];
  #coverage = Infinity;
  #available = Infinity;

  constructor(session, log, end, state = {}, snapshot = null) {
    this.#session = session;
    this.#log = log;
    this.#end = durationMs(end);
    this.delay = durationMs(state.delay ?? 0, maxDelayMs);
    this.source = durationMs(state.source ?? 0, end + maxDelayMs);
    this.watch = null;
    this.#heard = new Set();
    if (snapshot) {
      this.#feed = BroadcastFeed.restore(session, snapshot.feed, 4096);
      this.#baseOffset = this.#index = durationMs(snapshot.offset, log.length);
      this.#gridOnly = false;
      if (this.time !== state.time || this.time > this.limit || this.buffering ||
          this.#index < this.#feed.latest.size || this.#index > this.#feed.seq)
        throw new Error('Invalid checkpoint cursor');
    } else this.#display(Math.min(durationMs(state.time ?? this.limit), this.limit), false);
    const w = state.watch;
    if (snapshot && w !== null && (!w || !this.race.byNum.has(w.car) ||
        typeof w.id !== 'string' || !w.id || !Array.isArray(w.pending) ||
        !Array.isArray(w.heard) || !w.heard.every((x) => typeof x === 'string')))
      throw new Error('Invalid driver watch');
    if (w && this.race.byNum.has(w.car) && typeof w.id === 'string' && w.id) {
      this.watch = { car: w.car, id: w.id };
      this.#heard = new Set((Array.isArray(w.heard) ? w.heard : []).filter((x) => typeof x === 'string'));
      this.#alerts(false);
    }
    if (this.watch && Array.isArray(w.pending)) {
      for (const visit of w.pending) {
        const swap = this.race.byNum.get(w.car).handovers.find((e) => e.visit === visit);
        if (!swap || !this.#heard.has(visit) || (swap.from !== w.id && swap.to !== w.id) ||
            this.#pending.some((e) => e.visit === visit)) {
          if (snapshot) throw new Error('Invalid pending alert');
          continue;
        }
        this.#pending.push({ ...swap, car: w.car, incoming: swap.to === w.id });
      }
    }
  }
  get notice() { return this.#pending[0] ?? null; }
  get noticeCount() { return this.#pending.length; }
  get offset() { return this.#index; }
  get race() { return this.#feed.replay; }
  get time() { return this.race.end; }
  get limit() { return Math.min(this.#coverage, this.#end, Math.max(0, this.source - this.delay)); }
  get disconnected() { return Number.isFinite(this.#coverage); }
  get staleFor() { return Math.max(0, Math.min(this.#end, this.source - this.delay) - this.#coverage); }
  get buffering() { return Math.max(0, this.delay - this.source); }
  get finished() { return this.time === this.#end; }
  get reviewing() { return this.time < this.limit; }

  // The transport supplies a complete delivery boundary. The delayed view
  // can drain the buffered interval but cannot run into a partial timestamp.
  disconnect(completeCount) {
    if (this.disconnected || completeCount < this.#index) throw new Error('Invalid disconnect');
    durationMs(completeCount, this.#log.length);
    if (this.#log[completeCount - 1]?.receivedAt > this.source ||
        this.#log[completeCount]?.receivedAt <= this.source)
      throw new Error('Partial delivery boundary');
    this.#available = completeCount;
    this.#coverage = this.source;
  }
  checkpoint() {
    if (this.buffering) throw new Error('Cannot checkpoint before the start');
    return JSON.stringify({
      version: 1, session: this.#session, end: this.#end, offset: this.#index,
      state: this.state(), feed: this.#feed.snapshot(),
    });
  }
  // Build a candidate separately. No changes or notifications reach the
  // caller until the complete, contiguous response has passed validation.
  static recover(session, log, end, wire, batch) {
    const s = JSON.parse(wire);
    if (s.version !== 1 || s.session !== session || s.end !== end ||
        batch.session !== session || batch.source < s.state.source || !Array.isArray(batch.packets))
      throw new Error('Incompatible recovery data');
    const next = new BroadcastSession(session, log, end, s.state, s);
    next.source = durationMs(batch.source, end + maxDelayMs);
    const through = next.limit;
    if (batch.through !== through || !Number.isSafeInteger(batch.to) || batch.to < next.offset ||
        batch.to > log.length || log[batch.to]?.receivedAt <= through)
      throw new Error('Invalid recovery boundary');
    const delivered = new Map();
    let duplicates = 0;
    for (const { offset, event } of batch.packets) {
      if (!Number.isSafeInteger(offset) || offset < 1 || offset > batch.to ||
          event.session !== session || event.receivedAt > through)
        throw new Error('Unexpected recovery packet');
      if (offset <= next.offset) {
        // An overlap may include the saved anchor. Retries within the new
        // page must identify an identical delivery at the same offset.
        if (offset <= s.offset) {
          if (offset !== s.offset || JSON.stringify(decodePacket(event)) !== JSON.stringify(s.feed.last))
            throw new Error('Invalid recovery anchor');
        } else if (JSON.stringify(decodePacket(delivered.get(offset))) !== JSON.stringify(decodePacket(event)))
          throw new Error('Conflicting duplicate delivery');
        duplicates++;
        continue;
      }
      if (offset !== next.offset + 1 || event.seq <= next.#feed.seq) {
        const error = new Error('Missing or unordered recovery delivery');
        error.code = 'DELIVERY_GAP';
        throw error;
      }
      if (!next.#feed.ingest(event)) duplicates++;
      delivered.set(offset, event);
      next.#index++;
    }
    if (next.offset !== batch.to) throw new Error('Incomplete recovery response');
    next.#feed.advanceTo(through);
    next.#alerts(true);
    next.recovery = { from: s.offset, to: next.offset, through, duplicates };
    return next;
  }

  // Keep the simulator fixed while reviewing older material. On reaching
  // the broadcast, any remaining time advances the simulator as well.
  advance(delta) {
    durationMs(delta);
    const behind = this.limit - this.time;
    const target = this.time + delta;
    if (this.source < this.#end + this.delay)
      this.source = Math.min(this.#end + this.delay, this.source + Math.max(0, delta - behind));
    this.#display(Math.min(this.limit, target), true);
  }
  seek(time) {
    this.#display(Math.min(durationMs(time), this.limit), false);
  }
  setDelay(delay) {
    const reviewing = this.reviewing;
    this.delay = durationMs(delay, maxDelayMs);
    this.#display(reviewing ? Math.min(this.time, this.limit) : this.limit, true);
  }
  // Explicit simulation setup is the only control that can reposition the
  // source. Timeline navigation always goes through seek().
  position(source) {
    if (this.disconnected) throw new Error('Reconnect before repositioning');
    this.source = Math.min(durationMs(source), this.#end + this.delay);
    this.#pending = [];
    this.#heard.clear();
    this.#display(this.limit, false);
  }
  #display(target, notify) {
    const gridOnly = this.buffering > 0;
    let reset = !this.#feed || this.#gridOnly !== gridOnly;
    if (!reset && target < this.time) {
      this.#pending = [];
      reset = !this.#feed.rewindTo(target);
      if (!reset) {
        while (this.#index > this.#baseOffset && this.#log[this.#index - 1].receivedAt > target) this.#index--;
      }
    }
    if (reset) {
      this.#feed = new BroadcastFeed(this.#session, 4096);
      this.#gridOnly = gridOnly;
      this.#baseOffset = this.#index = 0;
      this.#pending = [];
    }
    while (this.#index < this.#available && this.#index < this.#log.length && this.#log[this.#index].receivedAt <= target) {
      const record = this.#log[this.#index++];
      if (!gridOnly || record.type === 'session' || record.type === 'entry')
        this.#feed.ingest(record);
    }
    this.#feed.advanceTo(target);
    this.#alerts(notify);
  }
  follow(car, id) {
    if (!this.race.byNum.get(car)?.driverIds.includes(id))
      throw new RangeError('Driver has not appeared on this car');
    this.watch = { car, id };
    this.#pending = [];
    this.#heard.clear();
    this.#alerts(false);
  }
  unfollow() {
    this.watch = null;
    this.#heard.clear();
    this.#pending = [];
  }
  dismiss() { this.#pending.shift(); }
  #alerts(notify) {
    if (!this.watch) return;
    const { car, id } = this.watch;
    const changes = this.race.byNum.get(car)?.handovers ?? [];
    this.#pending = this.#pending.filter((a) => changes.some((x) =>
      x.visit === a.visit && x.from === a.from && x.to === a.to));
    for (const swap of changes) {
      if (swap.from !== id && swap.to !== id) continue;
      if (this.#heard.has(swap.visit)) continue;
      this.#heard.add(swap.visit);
      if (notify) this.#pending.push({ ...swap, car, incoming: swap.to === id });
    }
  }
  state() {
    const watch = this.watch && {
      ...this.watch, heard: [...this.#heard], pending: this.#pending.map((x) => x.visit),
    };
    return { source: this.source, delay: this.delay, time: this.time, watch };
  }
}
if (typeof module !== 'undefined') module.exports = { BroadcastSession };
