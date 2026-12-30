# STINT timing events · v1

A timing adapter translates its source into JSON records. [RaceFeed](../events.js) accepts one record at a time and exposes the same [Replay](../engine.js) queries as the offline viewer. The engine reconstructs positions, deficits and recovery explanations. An adapter supplies the underlying observations.

## Try it locally

With Node.js 18 or later, run `node test_events.js` without any race data. To replay Daytona, first [build the local snapshot](../README.md#build-the-replay). From the repository root, choose a command for your local snapshot. The sprint example uses the [session catalogue](sessions.md).

```sh
node simulate.js --speed 60 > practice.ndjson
node simulate.js > full.ndjson
node simulate.js --snapshot dist/roar-2025-vp-1.json.gz > sprint.ndjson
```

At 60×, a race minute takes one second. The default speed of 0 emits the whole stream as fast as the reader allows. A speed of 1 uses real time. Speed affects delivery only. Keep the output private with the source timing data.

This example shows the standings at a chosen elapsed time. It works with any adapter that supplies the same records in delivery order.

```js
const { RaceFeed } = require('./events.js');

function standings(events, session, through) {
  const feed = new RaceFeed(session);
  for (const event of events) {
    if (event.receivedAt > through) break;
    feed.ingest(event);
  }
  feed.advanceTo(through);
  return feed.replay.board(through).all.map((s) => ({
    car: s.c.n, position: s.pos, laps: s.n, driver: s.driver, state: s.state,
  }));
}
```

For continuous playback, keep the feed and the first undelivered event between ticks. Drain the records due at each tick, including all ties, before rendering. `advanceTo` advances an idle clock without inventing observations. Use `feed.replay.summary(car, start, through)` for catch-up, with `car` from `feed.replay.byNum.get(number)`.

## One record, two times

This synthetic report says car 04 crossed the first sector line 31.240 seconds into the race. The engine learned about it 180 ms later.

```json
{
  "v": 1,
  "session": "practice-1",
  "seq": 12,
  "receivedAt": 31420,
  "at": 31240,
  "rev": 1,
  "type": "sector",
  "key": { "car": "04", "lap": 1, "sector": 1 },
  "data": { "splitMs": 31240 }
}
```

- **Race time** `at` places a fact in the race, in nonnegative integer milliseconds from the actual start. Continue counting across midnight and past 24 hours.
- **Availability** `receivedAt` is the earliest time the consumer can use that revision, on the same elapsed clock. It must be at least `at`. Stamp late reports when received. The historical projection releases reports through the watched clock. See [video synchronization](#video-synchronization) for confirmed handovers.
- **Delivery order** `seq` is a positive, increasing integer assigned by the adapter within a session. `receivedAt` is nondecreasing. Race time can go backwards. Gaps in sequence numbers are allowed. Preserve the counter across reconnects. Simultaneous reports within a channel are ordered by `at`, then `seq`.
- **Identity** is the tuple `(session, type, key)`. Car numbers, visit IDs, report IDs, driver IDs and session IDs are nonempty strings without surrounding whitespace. Preserve `"04"` and `"4"` as distinct cars. Retain the same ID across edits. Keep driver identity separate from the display name.
- **Revision** `rev` starts at 1. Send the entire replacement with a higher revision and fresh delivery metadata. A correction may change `at`. To withdraw a fact, send `data: null` with a higher revision. To change its key, withdraw the old key and issue the new one.

`readEvent(object)` checks the version, exact fields, types and time constraints and returns a copy. All integers must be safe JavaScript integers. `ingest` returns true for a new winning revision and false for a duplicate or stale revision. Reusing the current revision with different time or content throws. A new fact with a reused delivery sequence, a decreasing delivery clock or a different session also throws. A fresh delivery of an old fact can advance the clock without changing the standings.

The view is mutable and retains the latest revision of each fact, including withdrawals. An earlier board queried on that view reflects corrections already received. To reconstruct **what was known then**, replay only deliveries through that instant into a fresh feed. A feed created with an optional undo capacity also supports `rewindTo(time)`. It returns false without changing the projection when the retained history cannot cover the requested time. Store an ordered event log outside the engine when rewind is needed.

## Event fields

Every row uses the envelope above. The table lists the exact members of the `key` and `data` objects. Empty objects are written as `{}`. On withdrawal the entire data object becomes `null`.

| Type | Key | Data | Meaning |
| --- | --- | --- | --- |
| `session` | `{}` | `localStartMs`, optional `scoring` and `driverTiming` | Local milliseconds since midnight at session start, 0–86,399,999. Send at time zero. Omit scoring for races. Use `best-lap` for practice. Set `driverTiming` to `lap` for drivers observed on lap cards without confirmed handover times. |
| `entry` | `car` | `class`, `grid`, `team`, `model`, `driverId`, `driver`, optional `roster` | Grid and starting driver at race time zero. Practice uses a neutral order and a placeholder driver until a lap arrives. Overall grid position starts at 1. The other fields are strings. |
| `lap` | `car`, `lap` | `lapMs`, `inPit`, optional `driverId` and `driver` together | Completed lap. Lap cards can identify who drove the lap. This observation cannot trigger a handover alert. `inPit` is true or false for a timing line crossing in pit lane, or null when unknown. |
| `sector` | `car`, `lap`, `sector` | `splitMs` | Sector line crossing and individual split duration. The current replay supports sectors 1–3. |
| `pit.in` | `car`, `visit` | `{}` | Start an open visit. |
| `pit.out` | `car`, `visit` | `{}` | Close that visit. Exit time must follow entry. |
| `driver.change` | `car`, `visit` | `driverId`, `driver` | Incoming driver ID and name, effective at the matching pit exit. |
| `flag` | `id` | `state` | Track-wide `green`, `full-course-yellow`, `red`, `checkered` or `unknown`. |
| `control` | `id` | `text`, `cars`, `phase` | Message, array of explicitly named car numbers and optional procedure meaning. Use `[]` for no named cars. |
| `retirement` | `car` | `{}` | Explicit retirement. A long gap between crossings alone cannot establish this. |
| `weather` | `id` | `airF`, `trackF` | Finite numeric temperatures in °F. |
| `classification` | `{}` | `results` | Array of objects with `car`, `position` and `bestMs`. Positions must cover 1 through the field size exactly once. Best time can be null. Optional result fields are `status` (`dns` or `not-running`) and a positive `adjustmentMs` added to the last crossing for official gaps. |

Lap numbers start at 1. Lap times, best times and splits are positive integer milliseconds. Assign a distinct report ID to each separate flag, message or weather observation, even if the contents repeat. Visit IDs are scoped to one car. Use consistent driver IDs across that car’s stints.

## Incomplete evidence

- A sector can arrive before the finish line. `feed.sector("04", 1, 1)` returns its two times and split, or null. Only consecutive completed laps with increasing crossing times count toward the board. If a crossing is withdrawn, its suffix waits for the missing lap. Missing splits remain null.
- Count a visit at entry. Until exit, keep the existing driver and pause the stint clock. Credit the lane time when that driver stays in the car. On a swap, leave it unassigned. An unmatched exit waits for entry. A change waits for an exit with the same car, visit and race time. A late change revises driver attribution. The first open stop blocks subsequent visits until it closes. Overlapping visits are skipped until corrected.
- The first flag defaults to unknown. An open caution continues until another flag. Set `phase` to `pass-around`, `final-wave-by`, `end` or null. Null leaves the procedure unchanged. Translate procedures in the adapter so the engine can interpret messages in any language. A procedure alone cannot establish the recipient of a wave-around.
- An on-track recovery needs both green crossings and supporting evidence. The engine can confirm a reversal before it can locate the sector. Missing pit-line evidence prevents confirmation. See the [recovery rules](replay.md#lap-recoveries).
- A checkered flag marks cars finished as they cross. Only a complete classification covering all entries switches the board to official order, at its delivery time. Keep the final results out of entry records. A final non-running status cannot establish the time of a retirement. In practice the official best can differ from the fastest provisional lap, or be null if no time was accepted.

## Video synchronization

`BroadcastSession` defaults to `timing: 'video'`. The simulator supplies a complete, ordered buffer. For a confirmed handover, show the change at the later of pit exit plus the video delay and the latest required report plus any mandatory hold. The optional `minDelay` is a minimum hold in milliseconds after receipt. It also sets a floor on the video delay. A live adapter must enforce its own access rules before exposing records to the viewer.

Only first reports matching the car, visit and exit time can complete a buffered handover. A missing entry, unmatched exit, later lap or inferred stint cannot do so. The original delivery log, cursor and snapshot facts keep their receipt times. The viewer rebuilds the affected car from those facts before moving either clock. A rewind limits the buffer to what was available at the corresponding point in the video. A disconnect caps it at the last complete delivery boundary. Corrections, withdrawals, flags, lap cards and results keep the original receipt clock. Use `timing: 'receipt'` to replay all reports on that clock.

## Timing snapshots

`RaceFeed.snapshot()` returns a versioned object suitable for JSON serialization. It contains the session, clock, sequence, last delivery, fact count and one winning revision per logical key. Withdrawals prevent stale resends from reviving facts. Unpaired pit facts and incomplete laps remain available for later joins. The last delivery can itself be an ignored revision.

`RaceFeed.restore(session, snapshot, undoSize)` checks the envelope and facts, reconstructs the indexes and builds each car once. Derived states such as an open pit exit are recomputed. The restored undo window starts at the snapshot time. Snapshots grow with race history and contain private timing data. Use a trusted local snapshot for this simulator.

The [connection rehearsal](broadcast.md#how-recovery-works) adds a contiguous delivery offset and alert state outside the provider-independent event format.

## Pre-race driver list

An entry may supply a `roster` array of `{ driverId, driver }` objects with unique IDs scoped to that car. Reuse the IDs on handovers. Only a declared pre-race list belongs here. Keep all entries, including drivers who never start a stint. Avoid deriving IDs from future driving order. The Daytona importer takes names from the starting grid. Older snapshots without this field still work.

`BroadcastSession.driversFor(car)` merges declared and observed names for the selector. The timed projection keeps its own list of drivers who have actually appeared. Use `follow(car, id)` for a driver, `follow(car, null)` for every confirmed change on one car, and `unfollow()` to clear the watch.

## Driver observations in a race

An [OpenWEC](openwec.md) observation stream uses `driverTiming: "lap"` and retains race scoring. A placeholder at the start prevents the results roster from revealing a future driver. The last completed lap supplies the displayed driver. The stint duration is null. Withdrawing or rewinding a lap removes driver names learned only from that lap. Driver alerts still require a confirmed pit exit and a matching `driver.change`.

## Daytona adapter and checks

[daytona.js](../daytona.js) reads the local archive in memory and sorts the simulated deliveries. The archive lacks a live delivery log. The simulation makes each lap card and its available splits visible at lap completion, preserving the reconstructed earlier sector times. Other facts arrive at their recorded times. Race drivers appear at the start or a confirmed pit exit. Practice drivers appear on their first lap card. The adapter publishes results at the later of the last crossing and last flag. The later 2026 impound notice falls outside this simulation. Each snapshot supplies its own session ID. See [how the sources differ](sessions.md#how-the-sources-differ).

`node test_events.js` covers the contract, revisions, delays, pit joins, inference and playback speed with synthetic data. For the original 2026 snapshot, `node test_daytona.js` serializes and delivers 152,599 events, comparing all 60 cars at each minute from the start and once more at the finish. It checks the full recovery histories and the 393 ms between #75’s lap 319 crossing and confirmation by #4.

The [broadcast companion](broadcast.md) uses the same event generator inside the single-file viewer. It releases records on a delayed clock and keeps the unrestricted snapshot available in Replay mode. The built-in connection rehearsal runs offline.
