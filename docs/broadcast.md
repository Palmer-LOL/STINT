# Broadcast companion

Use **Broadcast** to rehearse watching a race on a delayed video stream. STINT plays the selected timing archive locally. You supply the video and choose the offset. No live timing service, video player or application server is involved.

The [combined viewer](sessions.md) supports all eleven sessions. Choose **Session** to switch events. Each has a separate saved broadcast. The two Rolex 24 races support driver alerts and the feed-drop drill. The examples and event offsets below use **2026 · Rolex 24 at Daytona**.

## Try a handover in 24 seconds

1. [Prepare the Daytona snapshot](../README.md#build-the-replay), run `python3 build.py --broadcast` and open `STINT-Broadcast-2026.html` in a browser.
2. On a fresh start the simulator is paused at **01:10:00** elapsed. The default delay is **30 seconds**, so the dashboard shows **01:09:30**. Car #75 is selected.
3. Open **Driver alerts**, select Maro Engel and choose **Follow driver**. You can select another car in Standings and the watch will stay with Engel.
4. Press play at **10×**. The Mercedes enters pit lane about 14 seconds later. At about 24 seconds, the delayed clock reaches pit exit. STINT announces the handover. If several changes arrive together, dismiss the first alert to see the next one. Select **View #75** to return to the car.
5. Open **Catch up** and choose **Mark this time**. Let the race run, then open **Catch up → Mark** to see the interval since that point.

To repeat the exercise, choose **Simulator → Practice · 01:10:00 → Set feed time**. On small screens the sliders icon opens Simulator settings. **Start at grid** sets the source clock to zero. With a positive delay the grid stays visible until the start reaches the broadcast.

## Step away overnight

Choose **Simulator → Try 8 hours** for a quick rehearsal, or open the [fictional overnight demo](https://palmer-lol.github.io/STINT/#overnight). Choose **Test missing history** to drop a delivery. The dashboard stays at the saved point and the alert queue stays intact. Choose **Retry full feed** to recover the entire interval.

To leave the downloaded broadcast running on the device clock, start at the current delayed broadcast. If you rewound, choose **Back to broadcast** first.

1. Select a car and optionally set a watch in **Driver alerts**. Open **Simulator** and leave **Remember this broadcast on this device** enabled.
2. Choose **1×** for real time, **60×** for an hour per minute or **900×** for eight hours in 32 seconds. Choose **Step away**. Once the saved time appears, you can close the file.
3. Reopen the same file in the same browser profile. The dashboard shows your departure point. You can see how much broadcast time has elapsed without seeing the new standings. **Keep my place** cancels the break.
4. Choose **Catch up**. STINT checks the missing deliveries, marks your departure time and opens a recap through the current delayed broadcast or the finish. Expand missed alerts to inspect each handover. An alert already open at departure stays in the queue. New alerts from the break appear only in the recap.
5. Choose **Revisit** to rewind to your mark, then **Back to broadcast** to return. **Catch up → Mark** reopens that recap while you are still at the return time. Once playback resumes, **Mark** covers the longer interval.

The [simulated source](../away.js) uses the archived delivery schedule and elapsed device time. Closing or suspending the viewer needs no background process. On return, the simulator reconstructs the deliveries through the delayed cutoff. Changing the device clock can change the interval. A time earlier than departure or a mismatch with the saved history blocks catch-up. The public demo keeps no saved state and offers only the instant rehearsal.

## Rehearse a feed drop

1. Choose **Simulator → Test feed drop**. This starts a separate run following the starting driver of #75. It uses your delay and pauses your regular broadcast without moving your mark or changing your watch. The exercise can reveal the first handover.
2. The connection drops between pit exit and the driver change. Both deliveries have the same timestamp. The viewer uses its remaining buffer, then stops one millisecond before the change. **Feed lost** shows how far the delayed clock has fallen behind. The exercise fast-forwards through the buffer and another 60 seconds of race time.
3. Choose **Try incomplete feed** to omit the change from the response. The viewer reports a missing event, keeps the stop open and issues no alert.
4. Choose **Reconnect**. A fresh reader loads the saved timing snapshot and applies the missing records through the delayed clock. The result shows the number of new events, repeats ignored and alerts. STINT compares the recovered facts, car histories, messages and alert state with an uninterrupted simulation.
5. Choose **Run again** or **Back to broadcast**. Press play to continue your own session.

At the default delay this represents a 90-second outage. The first 30 seconds are buffered. The reader resumes from 8,542 committed deliveries, adds 137 and ignores three repeated packets. The pit exit and handover appear together with one alert.

## Match the video

Use **Delay** to enter a number of race seconds, with up to three decimal places. Use the plus and minus buttons for one-second adjustments or choose a preset. If a stop appears on the dashboard five seconds before you see it on the video, add five seconds. If the timing appears late, reduce the delay. Choose **Apply delay**, then resume playback. For real-time video choose **1×**.

**Delay → Driver changes** has two settings. **Match pit exit on video** is the default. The driver, stint, race log and alert update together when both the video reaches pit exit and the confirmation is available. With a 30-second video delay, a change confirmed 20 seconds after pit exit appears with the video. A confirmation 45 seconds after exit arrives 15 seconds behind the video. **Replay report timing** reproduces exactly what the source knew at the watched instant, including the full delay after receipt. The historical archives put changes at exit, so the two modes normally look identical there.

The latest available race time is the simulated source time minus the delay, bounded by the start and the last crossing. A 30-second delay is always 30 seconds of race time. At 10× the same interval takes three seconds on the wall clock. The simulator continues through the delay after the last crossing so that the final result arrives on time.

| Control | Behavior in Broadcast |
| --- | --- |
| Pause, open a dialog or hide the page | Freeze ordinary playback. Press play to resume. |
| Step away | Hold the screen at departure while the simulated source advances independently. |
| Rewind, select a lap or choose a timestamp | Review an earlier point. The source clock holds while playback catches up. |
| Back to broadcast | Return to the latest delayed time. |
| Delay | At the broadcast, follow the new delayed time. While reviewing, keep the earlier position unless the new delay moves the limit behind it. |
| Jump to, timeline, arrows and chart | Stay within the available history. Future restarts, stops and results stay hidden. |
| Simulator | Set the source clock explicitly, before delay, using elapsed HH:MM:SS or HH:MM:SS.mmm. This starts a new rehearsal at the chosen point and skips historical alerts. |
| Replay | Open the unrestricted archive at the same viewed time. Its timeline, roster and jumps can reveal later events. Returning to Broadcast restores the delayed view. |

## Driver alerts and saved state

Select a car, open **Driver alerts** and choose a name or **Every driver change**. A single watch follows that car even while you look at another entry. A driver watch covers the start and end of their stints. A car watch covers every confirmed change, excluding stops where the same driver continues.

The alphabetical entry list comes from the pre-race grid. It gives no stint order or guarantee of participation. The dashboard, history and search still show only observed drivers. With older imports, choose an observed driver or follow all changes. Reimport from the grid to add the pre-race names. STINT uses car numbers and driver IDs, so separate drivers with the same display name can be distinguished.

For a first-stint test in the 2026 race, follow Kenny Habul in #75 at the default practice point. The incoming alert appears at the same moment as Engel’s outgoing alert would. To repeat with a car watch, select **Every driver change** and reset the simulator to the practice point.

A change needs a matching pit exit. Alerts fire when the required evidence is available on the watched clock, including when a later delivery completes the evidence. A repeated delivery, a rewind or a reload does not repeat a previously announced visit.

Broadcast saves a small per-session record in browser storage by default. It includes the selected car, source and viewed times, delay, playback speed, catch-up mark, followed driver ID and visit IDs for announced and pending alerts. Reload keeps undismissed alerts in the queue. Reload opens paused. The replay mode has its own temporary mark. Browser storage for local files can depend on the browser and file location. If unavailable, the simulator runs in memory and explains this in **Simulator settings**.

Uncheck **Remember this broadcast on this device** to stop saving and remove the stored session. **Clear saved session** also clears the current watch and mark. Both choices keep only a disabled preference. Enable saving again to remember the current view. Alerts are in-page only. No external notifications, tracking or network access are needed.

## How recovery works

The offline simulator publishes complete groups of deliveries with equal arrival times. If the link drops mid-group, the visible clock stops at the last complete instant once the buffer runs out. An exit received in a partial group stays outside the visible snapshot. The simulator retries it alongside the missing records.

`BroadcastSession.checkpoint()` serializes the [timing state](events.md#timing-snapshots), source and display clocks, delay, driver watch, pending alerts and last committed delivery offset. The offset counts records from one. The adapter’s `seq` can legitimately skip numbers, so a gap in `seq` alone cannot prove loss.

`BroadcastSession.recover()` builds a separate reader. The simulator supplies the session, source clock, delayed cutoff, last expected offset and ordered packets. The reader accepts exact repeats of the saved boundary packet and packets already received in the batch. Missing offsets, conflicting duplicates, an incomplete tail or a mismatched session prevent the new view from replacing the old one. On success it queues newly confirmed visits once per driver watch and retains pending alerts. Earlier history is needed only for an explicit rewind past the snapshot.

The drill holds its serialized snapshot in memory. Ordinary page reloads still use the small saved preferences and the bundled archive. **Step away** also saves the device time, speed, delivery count and departure position. After catch-up the saved recap uses the interval, watch and missed visit IDs. No timing snapshots go into browser storage. A live adapter would need a reliable way to identify complete boundaries and request all missing deliveries. Real connection behavior and any storage or retention terms remain untested.

## How to verify the delay

[BroadcastSession](../broadcast.js) gates the [Daytona events](../daytona.js) by `receivedAt`, with a narrow [exception for confirmed driver changes](events.md#video-synchronization). It gives the dashboard a [RaceFeed](events.md) projection through the watched instant. Standings, flags, weather, driver lists, pits, lap analysis, race control, alerts and the recap all read that projection. During the initial delay only the grid and session metadata are visible. The archive contains the complete race inside the file, so the delay protects against accidental spoilers in the interface. It does not hide the data from someone inspecting the file.

For small rewinds the event reader can reverse up to 4,096 recent deliveries, including superseded revisions. For longer rewinds it constructs a fresh projection from the beginning. The simulator uses estimated delivery times from the [archive adapter](events.md#daytona-adapter-and-checks). Actual transport latency and connection recovery require separate tests with an approved live source.

Run `node test_roster.js` for first-stint, same-name and car-wide watches. Run `node test_sync.js` to exercise late reports, source restrictions, rewind and recovery. Run `node test_broadcast.js` for synthetic clock, correction, reconnect and alert checks. With the local snapshot, `node test_daytona.js` also compares 60 cars at one-minute intervals and at the finish before and after rewinds. After building the broadcast file, run `python3 test_broadcast_ui.py` with [Playwright and Chromium](../README.md#tests) to check the offline desktop and phone interfaces, including an open stop on reload, the exact pass-confirmation boundary and the delayed finish.

Run `node test_recovery.js` with the local archive for the full-race comparison. It writes and reads a temporary private checkpoint, denies the restored reader access to earlier archive records and removes the file. It checks every delivery, all three race log views for every car, standings at intervals of up to a minute and every alert for the watched driver. A separate pass cuts each car’s pit stream at every handover and checks outgoing drivers and eligible returning drivers.

Keep both built HTML files, timing snapshots, generated event logs and timing exports private.
