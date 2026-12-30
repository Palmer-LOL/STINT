# STINT

**STINT is a second screen for endurance racing.** Follow a car or driver and catch up on what you missed without getting ahead of your broadcast.

Your car was second in class when you went to bed. It’s still second when you wake up. Did it stay there all night, or did it lose a lap and fight its way back?

STINT turns lap times, pit stops and race control messages into a recap for the car and time window you choose. Select a timestamp to revisit a driver change or see where a gap started to close.

**[Try the interactive demo](https://palmer-lol.github.io/STINT/)** · **[Open #75’s three-hour recap](https://palmer-lol.github.io/STINT/#catch-up)** · **[Skip ahead eight hours](https://palmer-lol.github.io/STINT/#overnight)**

The demo starts 11 hours and 24 minutes into the fictional race shown below. Press **Play** to follow Maya Hart in #75 or switch to **Replay** to explore all 24 hours. Your browser generates all 56 cars and their timing. Reload to start over.

[Build the replay](#build-the-replay) · [Try the overnight recap](#try-the-overnight-recap) · [Daytona 2027](#goals-for-the-2027-rolex-24-at-daytona)

## Screenshots

In this fictional race, the **[Broadcast dashboard](docs/screenshots/dashboard.png?raw=1)** shows #75 just 2.617 seconds behind the GTD Pro leader.

[![STINT dashboard with #75 highlighted in the standings, a lap time comparison, driver stints and the race log](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png?raw=1)

**[Catch up](docs/screenshots/catch-up.png?raw=1)** looks back three hours. #75 fell from second to 14th, passed the class leader to get its lap back and climbed back to second.

<p align="center">
  <a href="docs/screenshots/catch-up.png?raw=1">
    <img src="docs/screenshots/catch-up.png" width="660" alt="Three-hour recap for #75 with a class position chart, seven minutes off the lead lap and a gain of 4.292 seconds over the last ten green laps">
  </a>
</p>

## What works today

**STINT also runs offline on historical timing.** One HTML file contains the viewer and the sessions you import. It works without an account or server and sends no analytics.

- **[Broadcast](docs/broadcast.md)** simulates a timing feed. Set the delay to match your own video. The standings, flags, pit stops, alerts and recap only show what’s happened up to that point.
- **[Replay](docs/replay.md)** opens the full session. Compare lap times and sectors, inspect stints or jump to a restart. This mode can reveal later events.
- **Catch up** covers a custom interval or the time since you chose **Mark this time**. Broadcast can save your mark, car, driver, delay and playback position locally for each session. Saving is optional.
- **[Step away](docs/broadcast.md#step-away-overnight)** lets the simulated feed advance while the offline viewer is closed. Return to your saved position, then catch up through the delayed broadcast. Missed alerts appear together in the recap.
- **Driver alerts** let you follow someone on the starting grid before their first stint, or choose **Every driver change** on a car. Alerts wait for a confirmed change at pit exit, even when you’re watching another entry.

The [catalogue](docs/sessions.md) covers **11 Daytona sessions**. The 2025 and 2026 Rolex 24 replays include the full field, driver alerts and simulated outages. The 2025 Roar adds seven WeatherTech tests scored by best lap and two VP Racing SportsCar Challenge races.

## Goals for the 2027 Rolex 24 at Daytona

We’re aiming to run STINT alongside the live race. You should be able to mark your place on Saturday night, come back on Sunday and catch up without seeing anything beyond your broadcast. **Live timing access is still pending.** Public display would need separate approval.

For timely alerts, we need to know who’s driving as the car leaves the pits. Across 631 changes in the 2026 race, the median wait from pit exit to the new driver’s first completed lap was **107 seconds**. Even with a 30-second broadcast delay, an alert based on that lap would typically arrive more than a minute late.

| Milestone | Goal |
| --- | --- |
| [Roar Before the Rolex 24](https://www.imsa.com/competitors/2027-imsa-weathertech-sportscar-championship-event-information/) · January 22–24 | Check an authorized feed against official timing for car numbers, flags, stops and driver changes. Measure delivery delays. |
| Before race day | Repeat the [simulated outage](docs/broadcast.md#rehearse-a-feed-drop) on the live connection. Recover a missed handover and alert the viewer exactly once. |
| [Rolex 24 at Daytona](https://www.daytonainternationalspeedway.com/weekend-schedule/) · January 30–31 | Keep the standings, driver alerts and catch-up reports in sync with the broadcast for the full 24 hours. |

If live access is unavailable, we’ll continue testing with archived races. [OpenWEC](#compare-openwec-with-official-timing) currently serves as a historical cross-check.

## Build the replay

<details>
<summary>Build the fictional demo without downloading race data</summary>

Run `python3 build.py --demo` and open `dist/demo/index.html`. The [race generator](demo.js) recreates the same laps and pit stops on every visit. The demo keeps your changes in memory and starts fresh on reload.

Every push to `main` runs [Deploy STINT demo](https://github.com/Palmer-LOL/STINT/actions/workflows/deploy-demo.yml). It builds the fictional race and tests the dashboard, catch-up and overnight recovery at desktop and phone widths. Only the tested `index.html` goes to GitHub Pages. If the build or tests fail, the previous demo stays online. To redeploy without a code change, choose **Run workflow** on `main`.

</details>

Start with the **2026 Rolex 24**. You’ll need Python 3.10 or newer, [time zone data](docs/sessions.md#build-a-viewer-with-a-session-menu) for `America/New_York` and a browser with `DecompressionStream`.

**Race data is separate from the code.** From the repository root, fetch the [six IMSA / Al Kamel files](sources.json), verify their checksums and build the viewer. Use only records you have permission to access.

```sh
python3 import_daytona.py raw/daytona-2026-race --download
python3 build.py --broadcast
```

Open **STINT-Broadcast-2026.html** in your browser. To start in Replay mode instead, run `python3 build.py` and open **Daytona-2026.html**.

To repeat the import offline, replace `--download` with `--verify`. If you already have `replay.json.gz` beside `build.py`, skip the import.

### Follow a delayed broadcast

1. On first launch, **Broadcast** starts paused on **#75** at **01:09:30** elapsed, 30 seconds behind the simulator.
2. Open **Driver alerts**, select **Maro Engel** and choose **Follow driver**. Press play at **10×**. The handover alert appears about 24 seconds later.
3. To watch alongside a recording, switch to **1×** and adjust **Delay**. If STINT shows a stop five seconds before the video does, add five seconds.

**Delay → Driver changes** uses the video delay to absorb late confirmations. If a report arrives after the video shows pit exit, the change appears as soon as it is confirmed and permitted. Choose **Replay report timing** to reproduce the original arrival delays.

Try **Simulator → Test feed drop** to rehearse a disconnect during a handover without changing your saved broadcast.

### Try the overnight recap

In the [eight-hour demo](https://palmer-lol.github.io/STINT/#overnight), choose **Catch up**. See what happened between 11:24 and 19:24 elapsed, even though Maya Hart is driving #75 at both ends. To simulate a gap first, choose **Test missing history** and then **Retry full feed**. The dashboard waits for the complete interval.

In a downloaded broadcast, use **Simulator → Step away** to [close the viewer and return later](docs/broadcast.md#step-away-overnight). For a longer look at the historical race, try this example.

1. In the 2026 race, select **#75**, switch to **Replay** and choose **Jump to → Last hour**.
2. Open **Catch up → Custom**. In **Daytona (ET)**, set **Last watched** to Saturday **14:10** and **Through** to Sunday **08:10**. Choose **Apply**.
3. Expand **Timing evidence** and select a timestamp to revisit a lap recovery.

<details>
<summary>What happened to #75? (2026 race spoilers)</summary>

The Mercedes started and ended those 18 hours second in GTD Pro. In between, it fell to 13th, led the class and returned to the lead lap five times. Three recoveries came during pit cycles, one was a likely wave-around and one happened on track.

On lap 319, #75 crossed the line ahead of the #4 Corvette. STINT labels the recovery **Unclear** until the Corvette crosses 393 milliseconds later. Only then can it confirm the cars reversed order under green. The splits put the pass in sector two.

The [replay guide](docs/replay.md#lap-recoveries) explains how STINT weighs the evidence and why a wave-around can remain an inference.

</details>

### Build all 11 sessions

Install Poppler’s `pdftotext` for the 2025 flag reports. In a shell that expands wildcards, run the following commands.

```sh
python3 import_daytona.py --all raw --download -o dist
python3 build.py --broadcast STINT-Daytona.html --snapshots dist/*.json.gz
```

Open **STINT-Daytona.html** and choose **Session** to switch events. The [session guide](docs/sessions.md#how-the-sources-differ) explains which timing records are available for each.

## Timing events and offline simulation

Replay reads a complete snapshot. Broadcast sends the same engine one event at a time. Each adapter translates its source into a [common event format](docs/events.md) that records when something happened and when STINT learned about it. The simulator estimates delivery times because the archive has no live delivery log.

With Node.js 18 or newer, run `node simulate.js --speed 60` to stream the 2026 snapshot as newline-delimited JSON at one race minute per second. Omit `--speed 60` for an unpaced stream. Use `--snapshot dist/daytona-2025-race.json.gz` to select the 2025 race after building all sessions.

### Compare OpenWEC with official timing

The [OpenWEC adapter](docs/openwec.md) matched the finishing order of all 121 entries across the two Rolex 24 races. The December 2026 check found no Daytona laps or stints for #75. The adapter can stream a car’s laps where available, but inferred stints never trigger alerts.

After building all sessions, run the comparison below. Omit `--download` to use the local cache.

```sh
node openwec_cli.js --snapshot dist/daytona-2025-race.json.gz --car 75 --download
node openwec_cli.js --snapshot dist/daytona-2026-race.json.gz --car 75 --download
```

Keep timing exports, snapshots, generated streams, caches and viewers containing third-party timing private.

## Tests

The synthetic checks need Node.js 18 or newer and run without race data.

```sh
node test_events.js
node test_broadcast.js
node test_sync.js
node test_roster.js
node test_away.js
node test_openwec.js
```

With Python Playwright and Chromium installed, run `python3 test_demo_ui.py` to check the demo links, playback, recap timestamps, recovery and reset at desktop and phone widths. By default the test builds a temporary demo without race files. To check the exact page that will ship, run `python3 test_demo_ui.py dist/demo/index.html` after building the demo.

<details>
<summary>Run the Daytona regression and browser tests</summary>

With the 2026 `replay.json.gz` in the repository root, compare the simulator with Replay and check reconnection across all 631 driver changes.

```sh
node test.js
node test_daytona.js
node test_recovery.js
```

The optional desktop and phone tests run with networking disabled. Install Playwright in a virtual environment. If you already have Chromium, set `CHROMIUM` to its executable path and skip the browser installation.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 build.py
python3 build.py --broadcast
python3 test_ui.py
python3 test_broadcast_ui.py
```

For all 11 sessions, run the [import, simulator and browser checks](docs/sessions.md#verify-the-imports). With both broadcast files built, run `node test_away.js dist/daytona-*.json.gz` and `python3 test_away_ui.py` to compare both races with uninterrupted viewing and test returning from a closed tab.

</details>

## License

STINT's original code, documentation and artwork are released under the [WTFPL, version 2](LICENSE) (SPDX `WTFPL`). You may use, modify and redistribute them. The software comes without warranty.

The bundled fonts retain their **SIL Open Font License 1.1** terms. Their copyright and license notices ship in the repository and the generated HTML.

| Family | Copyright and license |
| --- | --- |
| Inter | [The Inter Project Authors](fonts/inter-LICENSE.txt) (2016 in the font metadata, 2020 in the accompanying notice) |
| Barlow Condensed | [The Barlow Project Authors](fonts/barlow-condensed-LICENSE.txt) |
| DM Mono | [The DM Mono Project Authors](fonts/dm-mono-LICENSE.txt) |

The project license grants no rights to third-party timing data, race control messages or trademarks. The raw exports, normalized snapshot and generated viewer containing those records are excluded from the repository. Check the applicable terms and permissions before redistributing race data or a built replay.

STINT is an independent project with no affiliation with IMSA, Al Kamel or the participating teams.
