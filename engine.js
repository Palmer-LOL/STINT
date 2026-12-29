// Integer elapsed milliseconds. Lookups include exactly the events at the cursor.
function countAt(rows, t, field = 0) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid][field] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function median(list) {
  if (!list.length) return null;
  const a = [...list].sort((x, y) => x - y),
    m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
// Legacy snapshots have English messages only. A timing adapter can supply
// the procedure explicitly, including null for a message with no effect.
function replayControlPhase(message) {
  const call = message.toUpperCase().replace(/[- ]/g, '');
  if (call === 'COMMENCEPASSAROUND') return 'pass-around';
  if (call === 'COMMENCEFINALWAVEBY') return 'final-wave-by';
  if (/^(THE(PASSAROUND|FINALWAVEBY)ISCOMPLETE|PITSOPEN|PREPAREFOR|COMMENCE)/.test(call))
    return 'end';
  return null;
}
class Replay {
  constructor(data) {
    if (data.version !== 1) throw Error('Unsupported session format');
    Object.assign(this, data);
    this.practice = Boolean(data.practice);
    // JSON cannot encode an unbounded pit interval. Keep the source intact.
    if (this.cars.some((c) => c.pits.some((v) => v[1] === null)))
      this.cars = this.cars.map((c) => ({ ...c, pits: c.pits.map(([a, b, p, q]) => [a, b ?? Infinity, p, q]) }));
    this.byNum = new Map(this.cars.map((c) => [c.n, c]));
    this.officialAt = data.officialAt ?? this.end;
    this.refreshFlags();
    this.refreshGrid();
    for (const c of this.cars) this.refreshCar(c);
  }
  // A race can have driver observations on lap cards without pit-exit times.
  get usesLapDrivers() {
    return this.practice || this.driverTiming === 'lap';
  }
  refreshGrid() {
    for (const c of this.cars)
      c.gridClass = 1 + this.cars.filter((b) => b.cls === c.cls && b.grid < c.grid).length;
  }
  refreshFlags() {
    this.yellows = this.flags.flatMap(([t, f], i) =>
      f === 'FCY' ? [[t, this.flags[i + 1]?.[0] ?? Infinity]] : [],
    );
    this.checkered = this.flags.find((x) => x[1] === 'FF')?.[0] ?? Infinity;
  }
  refreshCar(c) {
    c.runs = [];
    c.history = [];
    let first = 0,
      who = 0,
      run = 0;
    c.pits.forEach(([enter, exit, from, to], i) => {
      c.history.push([enter, 'in', i]);
      if (Number.isFinite(exit)) c.history.push([exit, 'out', i]);
      if (to !== null && from !== to) {
        c.runs.push([first, enter, who]);
        first = exit;
        who = to;
      }
      if (enter - run > 1800000 && this.greenBetween(run, enter))
        c.history.push([enter, 'fuel', enter - run]);
      run = exit;
    });
    c.runs.push([first, this.runEnd(c), who]);
    c.journal = this.rc.filter((x) => x[2].includes(c.n));
  }
  runEnd(c) {
    const last = c.laps.at(-1)?.[0];
    return c.out ?? (last >= this.checkered ? last : Infinity);
  }
  flagAt(t) {
    return this.flags[countAt(this.flags, t) - 1]?.[1] ?? 'UNKNOWN';
  }
  greenBetween(a, b) {
    if (this.flagAt(a) !== 'GF') return false;
    for (let i = countAt(this.flags, a); i < this.flags.length && this.flags[i][0] < b; i++)
      if (this.flags[i][1] !== 'GF') return false;
    return true;
  }
  yellowTime(a, b) {
    return this.yellows.reduce((s, [u, v]) => s + Math.max(0, Math.min(b, v) - Math.max(a, u)), 0);
  }
  // A classification without a finishing crossing cannot tell us when the
  // car stopped. End the estimate at its last observation, only at results.
  lastEvidence(c, t) {
    if (this.practice || t < this.officialAt || c.out != null ||
        (c.laps.at(-1)?.[0] ?? -1) >= this.checkered) return null;
    const pit = c.pits.at(-1);
    return Math.max(c.laps.at(-1)?.[0] ?? 0, (Number.isFinite(pit?.[1]) ? pit[1] : pit?.[0]) ?? 0);
  }
  sample(c, t) {
    const n = countAt(c.laps, t),
      last = c.laps[n - 1],
      seen = countAt(c.pits, t),
      pit = c.pits[seen - 1];
    const box = pit && pit[1] > t;
    const done = t >= this.checkered && last?.[0] >= this.checkered;
    const retired = c.out !== null && t >= c.out;
    const who = this.usesLapDrivers ? (last?.[2] ?? 0) : pit ? (box ? pit[2] : pit[3]) : 0;
    const final = t >= this.officialAt;
    let bestMs = null;
    if (this.practice) {
      if (final) bestMs = c.best;
      else for (let i = 0; i < n; i++)
        if (bestMs === null || c.laps[i][1] < bestMs) bestMs = c.laps[i][1];
    }
    const run = c.runs[countAt(c.runs, t) - 1];
    const observed = this.lastEvidence(c, t);
    const until = done ? last[0] : retired ? c.out : observed ?? t;
    // Credit time in pit lane only when a same-driver exit is known.
    const stintUntil = box ? Math.min(until, pit[0]) : until;
    return {
      c,
      n,
      last,
      seen,
      pit,
      run,
      who,
      driver: c.drivers[who],
      until,
      stintUntil,
      stint: this.driverTiming === 'lap' ? null : Math.max(0, Math.min(stintUntil, run[1]) - run[0]),
      bestMs,
      official: final,
      adjustment: final ? c.adjustment ?? 0 : 0,
      state: final && c.status === 'dns' ? 'DNS'
        : final && c.status === 'not-running' ? 'Not running'
        : observed !== null ? 'Last recorded'
        : this.usesLapDrivers ? (n ? (final ? 'Session complete' : 'Last recorded') : 'No timed lap')
        : retired
        ? 'Retired'
        : done
          ? 'Finished'
          : box
            ? 'In pits'
            : t === 0
              ? 'Grid'
              : t - (last?.[0] || 0) > 480000
                ? 'No crossing'
                : 'On track',
    };
  }
  board(t) {
    const all = this.cars
      .map((c) => this.sample(c, t))
      .sort((a, b) =>
        t >= this.officialAt
          ? a.c.finish - b.c.finish
          : this.practice
            ? (a.bestMs ?? Infinity) - (b.bestMs ?? Infinity) || a.c.grid - b.c.grid
            : b.n - a.n || (a.last?.[0] || 0) - (b.last?.[0] || 0) || a.c.grid - b.c.grid,
      );
    const classes = Object.create(null),
      ids = new Map();
    all.forEach((s, i) => {
      const list = (classes[s.c.cls] ??= []);
      s.pos = list.push(s);
      s.overall = i + 1;
      ids.set(s.c.n, s);
    });
    return {
      all,
      classes,
      ids,
      t,
      flag: this.flagAt(t),
      wx: this.weather[countAt(this.weather, t) - 1],
    };
  }
  // Compare at the last line the trailing car has crossed. A trip across
  // the timing line just before its rival is not a lap gained.
  gap(a, b) {
    if (this.practice)
      return a.bestMs && b.bestMs ? { ms: a.bestMs - b.bestMs } : null;
    if (!a.n || !b.n) return null;
    if (a.official && b.official) {
      if (a.n !== b.n) return { laps: b.n - a.n };
      return { ms: a.last[0] + a.adjustment - b.last[0] - b.adjustment };
    }
    if (a.n === b.n) return { ms: a.last[0] - b.last[0] };
    if (a.n > b.n) {
      const g = this.gap(b, a);
      if (!g) return null;
      return g.laps ? { laps: -g.laps } : { ms: -g.ms };
    }
    const lost = countAt(b.c.laps, a.last[0]) - a.n;
    if (lost > 0 || b.n - a.n > 1) return { laps: Math.max(lost, b.n - a.n - 1) };
    // The lead changed between crossings. A negative trailing gap would
    // reflect the old order, so wait for both to cross again.
    const ms = a.last[0] - b.c.laps[a.n - 1][0];
    return ms < 0 ? null : { ms };
  }
  // Reference only. A timed pit visit is not proof the car took fuel.
  typicalRun(c, t) {
    let spans = c.history
      .filter((e) => e[0] <= t && e[1] === 'fuel')
      .slice(-5)
      .map((e) => e[2]);
    return spans.length >= 2 ? median(spans) : null;
  }
  // Relative time gained across the last consecutive shared green laps.
  // Stop at a pit lane crossing, a yellow or a driver change in either car.
  duel(a, b, since = 0, max = 10) {
    const end = Math.min(a.n, b.n);
    if (end < 3 || a.state === 'Retired' || b.state === 'Retired') return null;
    const pair = [a.c, b.c];
    if (Math.abs(a.c.laps[end - 1][0] - b.c.laps[end - 1][0]) > 90000) return null;
    let i = end - 1;
    while (i > 0 && end - 1 - i < max) {
      if (
        pair.some((c) => {
          const lap = c.laps[i],
            prev = c.laps[i - 1];
          return (
            prev[0] < since ||
            lap[6] !== 0 ||
            prev[6] !== 0 ||
            lap[2] !== prev[2] ||
            !this.greenBetween(prev[0], lap[0])
          );
        })
      )
        break;
      i--;
    }
    const delta = (j) => a.c.laps[j][0] - b.c.laps[j][0];
    if (end - 1 - i < 2) return null;
    return {
      laps: end - 1 - i,
      start: i + 1,
      end,
      from: delta(i),
      to: delta(end - 1),
      gain: delta(i) - delta(end - 1),
    };
  }
  // One event per handover, pit cycle, applicable control note or flag.
  events(c, from, t, scope = 'focus') {
    const inside = (x) => x[0] >= from && x[0] <= t;
    const events = this.flags.filter(inside).map(([at, f]) => ({ at, kind: f }));
    if (this.practice && scope !== 'control') {
      for (const row of c.laps) {
        if (!inside(row)) continue;
        if (row[6]) events.push({ at: row[0], kind: 'pit-crossing' });
      }
    }
    const notes = scope === 'control' ? this.rc : c.journal;
    if (scope !== 'stops')
      for (const [at, message] of notes.filter(inside)) {
        if (!['FULL COURSE YELLOW', 'CHECKERED FLAG'].includes(message))
          events.push({ at, kind: 'rc', message });
      }
    if (scope !== 'control')
      c.pits.forEach(([a, b, p, q], i) => {
        if (a > t || b < from || (a < from && b > t)) return;
        const left = b <= t;
        events.push({
          at: left ? b : a,
          kind: left ? (p !== q ? 'swap' : 'pit') : 'entry',
          index: i + 1,
          duration: Math.min(t, b) - a,
          before: c.drivers[p],
          after: left ? c.drivers[q] : null,
        });
      });
    return events.filter((e) => scope !== 'stops' || e.index || e.kind === 'pit-crossing').sort((a, b) => b.at - a.at);
  }
  // A single pass through a class's crossings. Batch simultaneous timestamps.
  // Histories store changes only. They are built once per class, then clipped
  // to the closed interval before any narrative or graphic uses them.
  traceClass(cls) {
    this.traces ??= new Map();
    if (this.traces.has(cls)) return this.traces.get(cls);
    const rows = this.cars.filter((c) => c.cls === cls).map((c) => ({ c, n: 0, last: null }));
    const changes = new Map(rows.map((s) => [s.c.n, []]));
    const crossings = rows
      .flatMap((s) => s.c.laps.map((l) => [l[0], s, l]))
      .sort((a, b) => a[0] - b[0]);
    const record = (at) => {
      rows.sort((a, b) =>
        at >= this.officialAt
          ? a.c.finish - b.c.finish
          : this.practice
            ? (a.bestMs ?? Infinity) - (b.bestMs ?? Infinity) || a.c.grid - b.c.grid
            : b.n - a.n || (a.last?.[0] || 0) - (b.last?.[0] || 0) || a.c.grid - b.c.grid,
      );
      const leader = rows[0];
      if (at >= this.officialAt)
        for (const s of rows) { s.official = true; s.adjustment = s.c.adjustment ?? 0; }
      rows.forEach((s, i) => {
        const history = changes.get(s.c.n),
          prev = history.at(-1);
        // Use exactly the tower rule. One pending crossing is not a lost lap.
        const down = this.gap(s, leader)?.laps || 0;
        if (prev?.pos !== i + 1 || prev.down !== down) history.push({ at, pos: i + 1, down });
      });
    };
    record(0);
    let official = this.officialAt;
    for (let i = 0; i < crossings.length; ) {
      const at = crossings[i][0];
      if (official < at) record(official);
      if (official <= at) official = Infinity;
      while (i < crossings.length && crossings[i][0] === at) {
        const [, s, l] = crossings[i++];
        s.n++;
        s.last = l;
        if (this.practice) s.bestMs = Math.min(s.bestMs ?? Infinity, l[1]);
      }
      record(at);
    }
    if (official <= this.end) record(official);
    this.traces.set(cls, changes);
    return changes;
  }
  // Race control announces a procedure, not its individual recipients. Close
  // on the next phase as well, since some completion calls are missing.
  waveAt(at) {
    const current = this.flags[countAt(this.flags, at) - 1];
    if (current?.[1] !== 'FCY') return null;
    let phase = null;
    for (const [time, message, , procedure] of this.rc) {
      if (time > at) break;
      if (time < current[0]) continue;
      const call = procedure === undefined ? replayControlPhase(message) : procedure;
      if (call === 'pass-around' || call === 'final-wave-by')
        phase = { time, final: call === 'final-wave-by' };
      else if (call === 'end') phase = null;
    }
    return phase;
  }
  // Find an order reversal on the road. The two drivers are completing
  // DIFFERENT lap numbers. Require two paired green crossings, including
  // the rival's confirmation, inside the replay horizon.
  greenPass(c, i, rival, j, end) {
    const a = c.laps[i],
      b = rival.laps[j];
    const prevA = c.laps[i - 1],
      prevB = rival.laps[j - 1];
    if (!a || !b || !prevA || !prevB || Math.max(a[0], b[0]) > end) return null;
    const behind = prevA[0] - prevB[0],
      ahead = b[0] - a[0];
    // A large swing may be a car slowing or stopping away from pit lane.
    if (behind <= 0 || ahead <= 0 || behind + ahead > 5000) return null;
    const start = prevB[0],
      finish = b[0];
    if (finish >= this.checkered || !this.greenBetween(start, finish) || this.flagAt(finish) !== 'GF')
      return null;
    for (const [car, last, lap] of [
      [c, prevA, a],
      [rival, prevB, b],
    ]) {
      if (
        last[6] !== 0 ||
        lap[6] !== 0 ||
        last[2] !== lap[2] ||
        car.pits.some(([enter, exit]) => enter <= finish && exit > start)
      )
        return null;
    }
    // Only name a sector when complete splits show a single, unambiguous flip.
    let sector = null;
    const valid = (l) => l[3] && l[4] && l[5] && Math.abs(l[3] + l[4] + l[5] - l[1]) <= 1;
    if (valid(a) && valid(b)) {
      const s1 = behind + a[3] - b[3],
        s2 = s1 + a[4] - b[4];
      if (s1 && s2 && !(s1 < 0 && s2 > 0)) sector = s1 < 0 ? 1 : s2 < 0 ? 2 : 3;
    }
    return { behind, ahead, sector, confirmed: finish, rivalDriver: rival.drivers[b[2]] };
  }
  recovery(c, from, { at, down }, end) {
    const lap = countAt(c.laps, at),
      current = c.laps[lap - 1],
      previous = c.laps[lap - 2];
    const event = { at, from, down, lap, driver: this.sample(c, at).driver, kind: 'unclear' };
    if (!previous || current[0] !== at || from !== down + 1 || at >= this.checkered) return event;
    // At this crossing the leader has completed lap (lap + down). Use the
    // first car to record that lap, even if a different car leads next time.
    const peers = this.cars.filter((x) => x.cls === c.cls);
    const j = lap + down;
    const order = (k, through) =>
      peers
        .filter((x) => x.laps[k - 1]?.[0] <= through)
        .sort((a, b) => a.laps[k - 1][0] - b.laps[k - 1][0]);
    const leader = order(j, at)[0];
    if (!leader || leader === c) return event;
    const prior = leader.laps[j - 1];
    if (prior[0] > previous[0]) return event;
    event.leader = leader.n;
    const visit = (car, since) => car.pits.find(([a, b]) => a <= at && b > since);
    const pit = visit(leader, prior[0]);
    const own = visit(c, previous[0]);
    const wave = this.waveAt(at);
    // Staying out while the leaders stop can set up a final wave-by. A
    // simultaneous stop by the selected car is competing evidence.
    if (wave && !own && current[6] === 0 && (!pit || pit[1] <= wave.time)) {
      return { ...event, kind: 'wave', wave, leaderPitted: !!pit };
    }
    if (pit) {
      const next = leader.laps[j];
      const inPitGap = next && next[0] <= end && next[6] ? next[0] - at : null;
      return {
        ...event,
        kind: 'pit',
        entry: pit[0],
        inLane: pit[1] > at,
        inPitGap,
        yellow: this.flagAt(at) === 'FCY',
      };
    }
    if (this.yellowTime(prior[0], at) || wave) return { ...event, reason: 'caution' };
    if (own || current[6] !== 0 || prior[6] !== 0) return event;
    const nextLeader = order(j + 1, end)[0];
    if (!nextLeader) return { ...event, reason: 'pending' };
    if (nextLeader !== leader) return event;
    const pass = this.greenPass(c, lap - 1, leader, j, end);
    if (!pass) return event;
    // If the same driver also cleared the second-place car on the preceding
    // lap, keep that context separate from the single lap credited here.
    const runnerUp = order(j - 1, previous[0])[1];
    const earlier =
      runnerUp &&
      runnerUp !== c &&
      runnerUp !== leader &&
      this.greenPass(c, lap - 2, runnerUp, j - 1, at);
    return {
      ...event,
      kind: 'track',
      ...pass,
      previousPass: earlier ? { at: previous[0], car: runnerUp.n } : null,
    };
  }
  journey(c, start, end) {
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end < start ||
      end > this.end
    )
      throw new RangeError('Invalid recap interval');
    // Keep the classification curve for retired cars, but never count laps lost
    // after retirement as part of a struggle on track.
    const history = this.traceClass(c.cls).get(c.n);
    const i = countAt(history, start, 'at');
    const points = [
      { ...history[i - 1], at: start },
      ...history.slice(i, countAt(history, end, 'at')),
    ];
    const activeEnd = Math.max(start, Math.min(end, c.out ?? this.lastEvidence(c, end) ?? end));
    const spans = [],
      losses = [],
      positions = [];
    for (let j = 0; j < points.length; j++) {
      const pt = points[j],
        until = Math.min(activeEnd, points[j + 1]?.at ?? end);
      if (pt.at > activeEnd) break;
      const pos = positions.at(-1);
      if (pos?.pos === pt.pos) pos.until = until;
      else positions.push({ ...pt, until });
      const prev = spans.at(-1);
      if (prev?.down === pt.down) prev.until = until;
      else spans.push({ ...pt, until });
    }
    for (const span of spans) {
      const prior = losses.at(-1);
      if (span.down === 0) {
        if (prior && prior.back == null) prior.back = span.at;
        continue;
      }
      if (!prior || prior.back != null)
        losses.push({
          at: span.at,
          until: span.until,
          peak: span.down,
          peakAt: span.at,
          back: null,
        });
      else {
        prior.until = span.until;
        if (span.down > prior.peak) {
          prior.peak = span.down;
          prior.peakAt = span.at;
        }
      }
    }
    const pick = (dir) =>
      positions.reduce((best, p) => {
        const delta = (p.pos - best.pos) * dir;
        return delta > 0 || (delta === 0 && p.until - p.at > best.until - best.at) ? p : best;
      });
    const peak = spans.reduce((a, b) => (b.down > a.down ? b : a));
    // Include partial gains, e.g. three laps down to two. The opening
    // snapshot is a baseline, so adjacent recap intervals never double-count.
    const recoveries = [];
    for (let i = 1; i < spans.length; i++) {
      const from = spans[i - 1].down;
      if (spans[i].down < from) recoveries.push(this.recovery(c, from, spans[i], activeEnd));
    }
    return {
      points,
      positions,
      spans,
      losses,
      recoveries,
      peak,
      activeEnd,
      best: pick(-1),
      worst: pick(1),
      timeDown: losses.reduce((s, x) => s + x.until - x.at, 0),
    };
  }
  summary(c, start, t) {
    const journey = this.journey(c, start, t);
    const prev = this.board(start).ids.get(c.n),
      now = this.board(t).ids.get(c.n);
    const changes = c.pits.filter(([a, b, p, q]) => b > start && b <= t && p !== q);
    const times = c.laps.slice(prev.n, now.n).map((l) => l[1]);
    const drivers = this.usesLapDrivers
      ? c.laps.slice(prev.n, now.n).map((l) => c.drivers[l[2]]).filter((d, i, a) => !i || d !== a[i-1])
      : [prev.driver, ...changes.map((p) => c.drivers[p[3]])];
    return {
      start,
      t,
      prev,
      now,
      journey,
      change: prev.pos - now.pos,
      stops: now.seen - prev.seen,
      drivers,
      yellow: this.yellowTime(start, t),
      quick: times.length ? Math.min(...times) : null,
      events: this.events(c, start + (start === 0 ? 0 : 1), t),
    };
  }
}
if (typeof module !== 'undefined') module.exports = { Replay, countAt, median, replayControlPhase };
