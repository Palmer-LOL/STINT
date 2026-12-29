# Broadcast companion

Use **Broadcast** to rehearse watching a race on a delayed video stream. STINT plays the 2026 Daytona timing archive locally. You supply the video and choose the offset. No live timing service, video player or application server is involved.

## Try a handover in 24 seconds

1. [Prepare the Daytona snapshot](../README.md#build-the-replay), run `python3 build.py --broadcast` and open `STINT-Broadcast-2026.html` in a browser.
2. On a fresh start the simulator is paused at **01:10:00** elapsed. The default delay is **30 seconds**, so the dashboard shows **01:09:30**. Car #75 is selected.
3. Open **Driver alerts**, select Maro Engel and choose **Follow driver**. You can select another car in Standings and the watch will stay with Engel.
4. Press play at **10×**. The Mercedes enters pit lane about 14 seconds later. At about 24 seconds, the delayed clock reaches pit exit. STINT announces the handover. The alert stays on screen until dismissed or replaced. Select **View #75** to return to the car.
5. Open **Catch up** and choose **Mark this time**. Let the race run, then open **Catch up → Mark** to see the interval since that point.

To repeat the exercise, choose **Simulator → Practice · 01:10:00 → Set feed time**. On small screens the sliders icon opens Simulator settings. **Start at grid** sets the source clock to zero. With a positive delay the grid stays visible until the start reaches the broadcast.

## Match the video

Use **Delay** to enter a number of race seconds, with up to three decimal places. Use the plus and minus buttons for one-second adjustments or choose a preset. If a stop appears on the dashboard five seconds before you see it on the video, add five seconds. If the timing appears late, reduce the delay. Choose **Apply delay**, then resume playback. For real-time video choose **1×**.

The latest available race time is the simulated source time minus the delay, bounded by the start and the last crossing. A 30-second delay is always 30 seconds of race time. At 10× the same interval takes three seconds on the wall clock. The simulator continues through the delay after the last crossing so that the final result arrives on time.

| Control | Behavior in Broadcast |
| --- | --- |
| Pause, open a dialog or hide the page | Freeze the simulator and the viewed time. Press play to resume. |
| Rewind, select a lap or choose a timestamp | Review an earlier point. The source clock holds while playback catches up. |
| Back to broadcast | Return to the latest delayed time. |
| Delay | At the broadcast, follow the new delayed time. While reviewing, keep the earlier position unless the new delay moves the limit behind it. |
| Jump to, timeline, arrows and chart | Stay within the available history. Future restarts, stops and results stay hidden. |
| Simulator | Set the source clock explicitly, before delay, using elapsed HH:MM:SS or HH:MM:SS.mmm. This starts a new rehearsal at the chosen point and skips historical alerts. |
| Replay | Open the unrestricted archive at the same viewed time. Its timeline, roster and jumps can reveal later events. Returning to Broadcast restores the delayed view. |

## Driver alerts and saved state

Follow one driver on the selected car. The list contains only drivers already seen on that car. STINT uses the driver's ID and car number, so two drivers with the same display name can be distinguished. A change needs a matching pit exit. Alerts fire when the required evidence is available on the watched clock, including when a later delivery completes the evidence. A repeated delivery, a rewind or a reload does not repeat a previously announced visit.

Broadcast saves a small per-session record in browser storage by default. It includes the selected car, source and viewed times, delay, playback speed, catch-up mark, followed driver ID and visit IDs used to avoid repeated alerts. Reload opens paused. The replay mode has its own temporary mark. Browser storage for local files can depend on the browser and file location. If unavailable, the simulator runs in memory and explains this in **Simulator settings**.

Uncheck **Remember this broadcast on this device** to stop saving and remove the stored session. **Clear saved session** also clears the current watch and mark. Both choices keep only a disabled preference. Enable saving again to remember the current view. Alerts are in-page only. No external notifications, tracking or network access are needed.

## How to verify the delay

[BroadcastSession](../broadcast.js) gates the [Daytona events](../daytona.js) by `receivedAt`. It gives the dashboard a [RaceFeed](events.md) projection through the watched instant. Standings, flags, weather, driver lists, pits, lap analysis, race control, alerts and the recap all read that projection. During the initial delay only the grid and session metadata are visible. The archive contains the complete race inside the file, so the delay protects against accidental spoilers in the interface. It does not hide the data from someone inspecting the file.

For small rewinds the event reader can reverse up to 4,096 recent deliveries, including superseded revisions. For longer rewinds it constructs a fresh projection from the beginning. The simulator uses estimated delivery times from the [archive adapter](events.md#daytona-adapter-and-checks). Actual transport latency and connection recovery require separate tests with an approved live source.

Run `node test_broadcast.js` for synthetic clock, correction, reconnect and alert checks. With the local snapshot, `node test_daytona.js` also compares 60 cars at one-minute intervals and at the finish before and after rewinds. After building the broadcast file, run `python3 test_broadcast_ui.py` with [Playwright and Chromium](../README.md#tests) to check the offline desktop and phone interfaces, including an open stop on reload, the exact pass-confirmation boundary and the delayed finish.

Keep both built HTML files, generated event logs and timing exports private.
