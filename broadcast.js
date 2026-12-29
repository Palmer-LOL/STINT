// The viewer receives only the projection at the watched instant. The archive
// supplies a simulated source clock and a repeatable log in delivery order.
const BroadcastFeed = typeof module === 'undefined' ? RaceFeed : require('./events.js').RaceFeed;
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
  #session;
  #end;
  #heard;
  #gridOnly;

  constructor(session, log, end, state = {}) {
    this.#session = session;
    this.#log = log;
    this.#end = durationMs(end);
    this.delay = durationMs(state.delay ?? 0, maxDelayMs);
    this.source = durationMs(state.source ?? 0, end + maxDelayMs);
    this.watch = null;
    this.notice = null;
    this.#heard = new Set();
    this.#display(Math.min(durationMs(state.time ?? this.limit), this.limit), false);
    const w = state.watch;
    if (w && this.race.byNum.has(w.car) && typeof w.id === 'string' && w.id) {
      this.watch = { car: w.car, id: w.id };
      this.#heard = new Set((Array.isArray(w.heard) ? w.heard : []).filter((x) => typeof x === 'string'));
      this.#alerts(false);
    }
  }
  get race() { return this.#feed.replay; }
  get time() { return this.race.end; }
  get limit() { return Math.min(this.#end, Math.max(0, this.source - this.delay)); }
  get buffering() { return Math.max(0, this.delay - this.source); }
  get finished() { return this.time === this.#end; }
  get reviewing() { return this.time < this.limit; }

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
    this.source = Math.min(durationMs(source), this.#end + this.delay);
    this.notice = null;
    this.#heard.clear();
    this.#display(this.limit, false);
  }
  #display(target, notify) {
    const gridOnly = this.buffering > 0;
    let reset = !this.#feed || this.#gridOnly !== gridOnly;
    if (!reset && target < this.time) {
      this.notice = null;
      reset = !this.#feed.rewindTo(target);
      if (!reset) {
        while (this.#index && this.#log[this.#index - 1].receivedAt > target) this.#index--;
      }
    }
    if (reset) {
      this.#feed = new BroadcastFeed(this.#session, 4096);
      this.#gridOnly = gridOnly;
      this.#index = 0;
      this.notice = null;
    }
    while (this.#index < this.#log.length && this.#log[this.#index].receivedAt <= target) {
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
    this.notice = null;
    this.#heard.clear();
    this.#alerts(false);
  }
  unfollow() {
    this.watch = null;
    this.#heard.clear();
    this.dismiss();
  }
  dismiss() { this.notice = null; }
  #alerts(notify) {
    if (!this.watch) return;
    const { car, id } = this.watch;
    const changes = this.race.byNum.get(car)?.handovers ?? [];
    if (this.notice && !changes.some((x) => x.visit === this.notice.visit &&
        x.from === this.notice.from && x.to === this.notice.to)) this.dismiss();
    for (const swap of changes) {
      if (swap.from !== id && swap.to !== id) continue;
      if (this.#heard.has(swap.visit)) continue;
      this.#heard.add(swap.visit);
      if (notify) this.notice = { ...swap, car, incoming: swap.to === id };
    }
  }
  state() {
    const watch = this.watch && { ...this.watch, heard: [...this.#heard] };
    return { source: this.source, delay: this.delay, time: this.time, watch };
  }
}
if (typeof module !== 'undefined') module.exports = { BroadcastSession };
