# STINT

**An offline endurance racing replay that tells you what happened while you were away.**

You left the #75 Mercedes in P2 and came back to find it in P2. In between, it dropped to P13, led GTD Pro and got back onto the lead lap five times. STINT reconstructs that story from the timing records and lets you jump to the crossings behind it.

The current replay covers all 60 cars in GTP, LMP2, GTD Pro and GTD at the **2026 Rolex 24 at Daytona**. It runs in a single HTML file with no account, analytics, external fonts or server. The browser computes the recap locally.

## Build the replay

Use Python 3.10 or newer and a recent browser with `DecompressionStream`. The importer and builder use only the Python standard library.

**Race data is supplied separately.** If you already have a STINT snapshot for this race, place `replay.json.gz` beside `build.py` and skip the import. Otherwise, use the six exports listed in [sources.json](sources.json) from the [IMSA / Al Kamel archive](https://imsa.results.alkamelcloud.com/?season=26_2026&evvent=02_Daytona%20International%20Speedway). Save local copies you have permission to use under these names in a directory called `raw`.

| Export | Local file |
| --- | --- |
| Official starting grid | `grid.csv` |
| Official race results | `official.csv` |
| Lap and sector time cards | `lap.csv` |
| Flags and race control messages | `rc.csv` |
| Pit stop time cards | `stops.json` |
| Race weather | `weather.csv` |

From the repository root, import the exports once.

```sh
python3 import_daytona.py raw
```

The importer checks the car IDs, lap counts and elapsed times. It writes `replay.json.gz` and refreshes the SHA-256 checksums in `sources.json`. Review any changes to the manifest before committing.

Build the viewer and open **Daytona-2026.html** in your browser.

```sh
python3 build.py
```

## Follow a delayed broadcast

Run `python3 build.py --broadcast` to build **STINT-Broadcast-2026.html**. Both builds include the original Replay and the delayed Broadcast mode. The broadcast build opens paused on #75 at 01:09:30, 30 seconds behind the simulated feed.

Choose **Driver alerts → Follow driver**, then press play. At the default 10× speed you’ll see a handover in about 24 seconds. Adjust **Delay** to match a video. Standings, stints, weather, lap analysis, race control, alerts and catch-up share the same clock. The [broadcast guide](docs/broadcast.md) covers timing, navigation and local storage. This is an offline simulation.

Choose **Simulator → Test feed drop** to rehearse a disconnect during a driver change. Try an incomplete response, then reconnect from a timing snapshot. The [recovery drill](docs/broadcast.md#rehearse-a-feed-drop) leaves your saved broadcast alone.

## Try the overnight recap

1. Start with **#75** selected. Open **Catch up → Custom**.
2. Choose Saturday **14:10** through Sunday **08:10** in Daytona time and select **Apply**.
3. Expand **Timing evidence** to see three pit cycles, one likely wave-around and one on-track recovery. Select a timestamp to replay that moment.

The engine counts gains against the class leader, including partial recoveries by cars several laps down. A wave-around is an inference from race control calls and pit activity. An on-track recovery requires the cars to reverse order under green with no pit visit. When the evidence is incomplete or mixed, the recap says **Unclear**.

The [replay guide](docs/replay.md) covers the controls, the timing model, the recovery rules and the source layout.

## Timing events and offline simulation

The [event model](docs/events.md) defines how a timing adapter delivers laps, sectors, pit visits, driver changes, flags and corrections. The engine can consume these records one at a time. Broadcast runs the adapter inside the browser. Replay reads the full snapshot directly.

With the local snapshot in place, `node simulate.js --speed 60` writes newline-delimited JSON to standard output at one race minute per second. Omit the speed for an unpaced stream. Keep generated timing files private.

## Tests

Run the synthetic event tests with Node.js 18 or newer. They need no race data.

```sh
node test_events.js
node test_broadcast.js
```

The regression suite uses the local snapshot and Node.js 18 or newer. It checks 36,756 lap crossings, 1,525 pit visits and 312 lap gains, including the exact point when the replay has enough evidence to confirm a pass.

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
