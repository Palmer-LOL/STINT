# STINT

**An offline endurance racing replay that tells you what happened while you were away.**

You left the #75 Mercedes in P2 and came back to find it in P2. In between, it dropped to P13, led GTD Pro and got back onto the lead lap five times. STINT reconstructs that story from the timing records and lets you jump to the crossings behind it.

STINT covers the **2025 and 2026 Rolex 24 at Daytona**, the seven WeatherTech tests at the 2025 Roar and both VP Racing SportsCar Challenge races from that weekend. The example above is from 2026. Everything runs in a single offline HTML file with no account, analytics, external fonts or server.

## Build the replay

Use Python 3.10 or newer and a recent browser with `DecompressionStream`. Importing the 2025 race flag reports requires Poppler’s `pdftotext`. The [import guide](docs/sessions.md) lists the sources, session IDs, dependencies and timing assumptions.

**Race data is supplied separately.** For a session menu with all eleven sessions, the following commands fetch the historical files from IMSA / Al Kamel, verify their checksums and build **STINT-Daytona.html**. Use only records you have permission to access. Once the files are local, replace `--download` with `--verify` to repeat the import offline.

```sh
python3 import_daytona.py --all raw --download -o dist
python3 build.py --broadcast STINT-Daytona.html --snapshots dist/*.json.gz
```

Open the file and use **Session** to select a race or test. Race positions follow completed laps. Practice uses fastest laps. Each broadcast has its own saved position, delay and driver watch.

To build only the original 2026 replay, place the six local files in [sources.json](sources.json) directly in `raw/` and run the commands below. With the full set above, use `raw/daytona-2026-race` as the input folder instead. Skip the first command if you already have the 2026 `replay.json.gz` beside `build.py`.

```sh
python3 import_daytona.py raw --verify
python3 build.py
```

Open **Daytona-2026.html** for the examples below, or select **2026 · Rolex 24 at Daytona** in the combined viewer.

## Follow a delayed broadcast

Run `python3 build.py --broadcast` to build **STINT-Broadcast-2026.html**. Both builds include the original Replay and the delayed Broadcast mode. The broadcast build opens paused on #75 at 01:09:30, 30 seconds behind the simulated feed.

Choose **Driver alerts → Follow driver**, then press play. At the default 10× speed you’ll see a handover in about 24 seconds. Adjust **Delay** to match a video. Standings, stints, weather, lap analysis, race control, alerts and catch-up share the same clock. The [broadcast guide](docs/broadcast.md) covers timing, navigation and local storage. This is an offline simulation.

Choose **Simulator → Test feed drop** to rehearse a disconnect during a driver change. Try an incomplete response, then reconnect from a timing snapshot. The [recovery drill](docs/broadcast.md#rehearse-a-feed-drop) leaves your saved broadcast alone.

## Try the overnight recap

In the 2026 session, switch to **Replay** and jump to the final hour.

1. Start with **#75** selected. Open **Catch up → Custom**.
2. Choose Saturday **14:10** through Sunday **08:10** in Daytona time and select **Apply**.
3. Expand **Timing evidence** to see three pit cycles, one likely wave-around and one on-track recovery. Select a timestamp to replay that moment.

The engine counts gains against the class leader, including partial recoveries by cars several laps down. A wave-around is an inference from race control calls and pit activity. An on-track recovery requires the cars to reverse order under green with no pit visit. When the evidence is incomplete or mixed, the recap says **Unclear**.

The [replay guide](docs/replay.md) covers the controls, the timing model, the recovery rules and the source layout.

## Timing events and offline simulation

The [event model](docs/events.md) defines how a timing adapter delivers laps, sectors, pit visits, driver changes, flags and corrections. The engine can consume these records one at a time. Broadcast runs the adapter inside the browser. Replay reads the full snapshot directly.

Use `node simulate.js --snapshot dist/daytona-2025-race.json.gz` for 2025. With the original local snapshot in place, `node simulate.js --speed 60` writes newline-delimited JSON to standard output at one race minute per second. Omit the speed for an unpaced stream. Keep generated timing files private.

## Compare OpenWEC with official timing

The [OpenWEC adapter](docs/openwec.md) checks historical classifications against the full Daytona field and can stream a single car’s laps when available. After building the snapshots, run the commands below. Omit `--download` to repeat a comparison from the private cache.

```sh
node openwec_cli.js --snapshot dist/daytona-2025-race.json.gz --car 75 --download
node openwec_cli.js --snapshot dist/daytona-2026-race.json.gz --car 75 --download
```

The comparison reports missing laps separately from mismatches. STINT never uses inferred stints to trigger handover alerts.

## Tests

Run the synthetic event tests with Node.js 18 or newer. They need no race data.

```sh
node test_events.js
node test_broadcast.js
node test_openwec.js
```

Run the [multi-session checks](docs/sessions.md#verify-the-imports) to validate the complete catalogue against the source records, simulator and browser.

The original 2026 regression suite uses `replay.json.gz` and Node.js 18 or newer. It checks 36,756 lap crossings, 1,525 pit visits and 312 lap gains, including the exact point when the replay has enough evidence to confirm a pass.

```sh
node test.js
node test_daytona.js
node test_recovery.js
```

The second command compares the simulated feed with the replay for all 60 cars at one-minute intervals and at the finish. It verifies the overnight recap before the rest of the race has arrived and repeats the comparison after rewinds. The third interrupts a handover, resumes in a new reader and checks the entire race against an uninterrupted run. It also repeats the drop at every driver change using individual pit records.

Optional browser tests use Python Playwright and Chromium. Run them after building the HTML, preferably in a virtual environment.

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 test_ui.py
python3 build.py --broadcast
python3 test_broadcast_ui.py
```

Set `CHROMIUM` to an existing Chromium executable to use it instead. The tests exercise desktop and phone layouts with networking disabled.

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
