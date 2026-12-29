# OpenWEC historical adapter

Use the [public single-car endpoint](https://www.openwec.com/api-keys) for historical lap observations when coverage exists. The [data policy](https://www.openwec.com/data-policy) explains OpenWEC’s use of Al Kamel exports, duplicate rows, inferred stints and limited IMSA lap coverage. A listed session can have no timing data. This adapter has no live connection or automatic failover.

## Check a Daytona classification

Use Node.js 18 or newer and the two [local Daytona snapshots](sessions.md). Run the following commands from the project root.

```sh
node openwec_cli.js --snapshot dist/daytona-2025-race.json.gz --car 75 --download
node openwec_cli.js --snapshot dist/daytona-2026-race.json.gz --car 75 --download
```

The commands print a JSON comparison. They request only the event and session listings, unpaginated results and the selected car’s lap and stint endpoints. No API key, registration or upload is involved. Keep the local cache, comparison output and streams private.

The default is offline. With `--download`, missing responses are saved under `raw/openwec/`, including recognised no-data responses. Omit the flag to repeat the comparison from the same inputs. Use a new directory such as `--cache raw/openwec-recheck` with `--download` to check for a backfill. Unexpected HTTP errors, rate limits and malformed payloads fail the command.

### Interpreting the report

- `sessions[0]` is the WeatherTech race selected by the official event folder and timestamp. Other races with the same name at that event are checked individually because a classification can appear under another series label.
- `verifiedIds` contains only complete matches. Every car number, class, finishing position, lap count, official best time and corresponding lap must agree with the reference. Duplicate copies count once. Conflicting copies stop the comparison. Exit code 2 indicates that no candidate qualified. This is a cross-check using an existing official archive.
- `coverage.laps` and `coverage.inferredStints` are null when the endpoint reports no data. A list with zero records has count 0. `comparison.differences` is null when there are no laps to compare. Check `missing` and `unavailable` alongside differences. They include absent laps and fields that could not be compared directly.
- The classification check passes the official grid and timed history through `RaceFeed`, substituting the verified OpenWEC order and best times only at the simulated results boundary. The input archive stays unchanged. `reportedTotalMs` converts OpenWEC’s field as labelled. It never drives the simulation. Roster slots do not establish driving order.
- The position in class is computed from overall positions within that class. `driversObserved` lists drivers who actually appeared in the official timing. An entered driver may never have driven.

### Daytona findings on 28 December 2026

The WeatherTech sessions had empty results. The [2025 candidate](https://api.openwec.com/api/v1/sessions/5190/results) and [2026 candidate](https://api.openwec.com/api/v1/sessions/5587/results) were labelled PilotChallenge. The latter also appeared under [another session](https://api.openwec.com/api/v1/sessions/5589/results). Session IDs are observations, never hardcoded routing rules.

The full-field checks passed for both years. Neither the named race nor the matching alternatives supplied laps or stints for car 75. For 119 of 121 entries, the value labelled `total_time_s` equalled the whole minutes of official elapsed time. The two shorter entries agreed in seconds. Multiplying the suspect field by 60 would still lose precision. The adapter excludes it from event timing.

## Read one session directly

Check metadata, the selected result, lap coverage and inferred stint ranges with `--session`. Use `--events` for an isolated stream of one car’s actual lap observations. The example uses a different race with lap coverage, the 2026 Le Mans 24 Hours.

```sh
node openwec_cli.js --session 6556 --car 7 --download
node openwec_cli.js --session 6556 --car 7 --events > car.openwec.ndjson
```

Add `--speed 60` for a paced stream. The first command caches the data for the second. Requesting events for a car without laps fails before any records are emitted. The stream is designed for the [event reader](events.md) and broadcast clock. Its only grid slot represents the car being observed. It cannot establish a field position.

The [adapter](../openwec.js) preserves string car IDs and rejects conflicting copies, skipped laps, inconsistent clocks and mixed cars. It infers a missing lap duration or elapsed time only from a continuous timed sequence. The local start comes from crossing clock minus elapsed time, modulo one day. A full stream requires a local time anchor. Splits become available with their lap card. An unknown driver stays unknown.

A lap with a different driver identifies the driver at the crossing. A crossing in pit lane does not identify entry or exit. Inferred stint ranges are available separately. No lap observation creates a pit visit, driver-change alert, retirement or race-wide flag. The simulator uses crossing time for card availability because historical records cannot measure live delivery delay.

Run `node test_openwec.js` for synthetic checks of identity, timing, classification, cached responses, delayed playback, rewind and snapshot restoration.
