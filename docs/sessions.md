# Importing Daytona sessions

The [session catalogue](../sessions.json) describes both Rolex 24 races, seven WeatherTech test sessions at the 2025 Roar and both VP Racing SportsCar Challenge races from that weekend. Each entry has a separate ID, session date, scoring format, source URLs and SHA-256 checksums. The 2026 entry reuses [sources.json](../sources.json). These files contain references to the IMSA / Al Kamel results archive. The timing records stay local.

## Build a viewer with a session menu

Use Python 3.10 or newer. Install the Poppler command-line tools for the 2025 race flag reports. The importer calls `pdftotext -layout` for those PDFs. Python needs an IANA time zone database for `America/New_York`. On systems without one, install the Python `tzdata` package. The generated viewer only needs a current browser with `DecompressionStream`.

From the repository root, use these commands for the full historical set.

```sh
python3 import_daytona.py --all raw --download -o dist
python3 build.py --broadcast STINT-Daytona.html --snapshots dist/*.json.gz
```

Open **STINT-Daytona.html** locally. The menu follows the order of the snapshot arguments. Use **Session** to switch between events. The broadcast delay, clock, selected car, driver watch and mark are saved per session when browser storage is available. The URL fragment identifies the mode and session. Replay mode allows unrestricted navigation. Driver alerts and the feed-drop drill are available for the two endurance races with confirmed changes.

Only `--download` requests files from the archive. It retrieves missing files, checks every input against the catalogue and leaves existing files untouched. Use only data you have permission to access. If a hash differs, inspect the source before changing the catalogue. The importer never refreshes checksums itself. To repeat the full import without network access, run the following command.

```sh
python3 import_daytona.py --all raw --verify -o dist
```

For one race, pass its own folder instead of the parent. An explicit session defaults to `dist/<id>.json.gz`. Set `-o` to choose a different output file. The simulator writes newline-delimited JSON to standard output. Add `--speed 60` to run at one race minute per second.

```sh
python3 import_daytona.py --session daytona-2025-race raw/daytona-2025-race --download
python3 build.py --broadcast dist/Rolex-2025.html --snapshots dist/daytona-2025-race.json.gz
node simulate.js --snapshot dist/daytona-2025-race.json.gz > dist/rolex-2025.ndjson
```

For a completely offline import, put the files named in the catalogue under `raw/<id>/`. Use `--verify` for the pinned set. Without that flag, local imports still check the records for consistency. The original command `python3 import_daytona.py raw` expects the six 2026 files directly under `raw/` and writes `replay.json.gz`. Only the original metadata-free snapshot uses the legacy session ID.

## How the sources differ

| Timing records | Scoring and evidence |
| --- | --- |
| [2025 Rolex 24](https://imsa.results.alkamelcloud.com/Results/25_2025/02_Daytona%20International%20Speedway/01_IMSA%20WeatherTech%20SportsCar%20Championship/202501251340_Race/24_Hour%2024/) | Grid, lap and stop cards, flags PDF, replay pit loops, results and weather. The final classification identifies cars that were no longer running. It gives no time of retirement. |
| [2026 Rolex 24](https://imsa.results.alkamelcloud.com/Results/26_2026/02_Daytona%20International%20Speedway/01_IMSA%20WeatherTech%20SportsCar%20Championship/202601241340_Race/24_Hour%2024/) | The flags CSV includes race control messages, so explicit retirements and wave-around calls can be timed. |
| [2025 Roar WeatherTech tests](https://imsa.results.alkamelcloud.com/Results/25_2025/01_ROAR%20Before%20the%2024/01_IMSA%20WeatherTech%20SportsCar%20Championship/) | Order by quickest recorded lap. Until a first lap, list cars by number. The official order and accepted best times replace provisional results at the end. Some laps were ineligible. Some entries set no time. |
| [2025 Roar VP races](https://imsa.results.alkamelcloud.com/Results/25_2025/01_ROAR%20Before%20the%2024/03_IMSA%20VP%20Racing%20SportsCar%20Challenge/) | Race order uses laps and crossing times. The results include a nonstarter and four positive time adjustments across two races. Apply the adjusted order and gaps only at classification. |

The actual start is the local crossing clock minus elapsed time, modulo one day. Each card must agree within one millisecond. The date and Eastern time zone anchor UTC weather samples. Elapsed timing continues through midnight and the checkered flag. The replay publishes results at the later of the final crossing and final flag. This is a simulated publication time.

For either Rolex 24, the importer reads the declared drivers from the grid’s `DRIVER_1` through `DRIVER_6` columns and includes the starter. STINT sorts this list separately from the lap and pit history. Existing snapshots still support every-change alerts. Reimport to select a driver before their first stint.

For endurance races, STINT merges all stop cards by the exact car number, orders the visits, checks lap drivers against pit exits and records only confirmed changes. In 2025, the results summary totals 1,628 stops. The detailed cards have 1,622 timed visits. The replay records 12 additional terminal entries without exits. STINT shows 1,634 **pit visits** because it counts entries. It leaves those 12 visits open. The last confirmed observation bounds the final stint estimate for a car with no known finish or retirement time.

The VP races use the replay archive’s pit entry and exit loops. The WeatherTech tests use its flag transitions at one-second resolution. Practice drivers appear as each lap is recorded. A lap through pit lane is shown as a crossing. The available records cannot establish every handover time, so the viewer omits practice stint estimates and change alerts.

## Add a compatible session

Add a record under `sessions` or pass a separate catalogue with `--catalog FILE`. Give each session a unique lowercase ID, used for the key, `info.id`, output filename, event stream and saved state. Set `title`, `series`, `source`, local start `date` and `kind` (`race` or `practice`). Optional `durationMs`, `focus`, `feedMs` and `previewMs` control navigation and the initial view.

Use the matching file set in the catalogue as a template. Each file needs a URL and SHA-256 checksum for verified imports. Set `archive` and `member` for a shared ZIP and its exact replay path. The reader streams the named member without extracting the archive. The current adapter supports these Daytona file layouts and a single overnight rollover for pit clocks. A provider with different fields, timing conventions or handover evidence needs its own mapping to the [event model](events.md).

## Verify the imports

Run these checks with the full set of local inputs and snapshots. The last command also needs Python Playwright and Chromium.

```sh
python3 test_imports.py raw dist
node test_sessions.js dist/*.json.gz
python3 test_sessions_ui.py STINT-Daytona.html
```

The first check compares source rows, grids, classifications, drivers, sectors, pit records and expected counts. The second compares the full replay with the event reader and delayed viewer every minute, at flag changes, just before classification and at the end. It also restores snapshots and rewinds the delayed viewer. The browser suite switches between sessions offline at desktop and phone widths, checks saved state and exercises recovery during a 2025 driver change.
