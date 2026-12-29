# Replay guide

[STINT](../README.md) runs from a single local HTML file. The steps below use unrestricted Replay mode for the 2026 Rolex 24 at Daytona. See the [broadcast guide](broadcast.md) for the delayed simulator.

The [session guide](sessions.md) covers switching events, practice timing, official adjustments and incomplete pit or retirement records.

## A quick drive through the data

1. The initial view is paused at 23:52:00 elapsed. The GTD Pro #75 Mercedes-AMG of 75 Express and #1 BMW of Paul Miller Racing have both finished lap 656. Choose **Catch up**. Over the last ten consecutive green laps, the Mercedes has cut the gap from 4.466 to 2.619 seconds.
2. Select **Gap** to see that comparison by lap. The orange car in the legend is your selection. Change the purple comparison car in the dropdown. **Sectors** lists actual splits. Select a chart point or a sector row to move to that lap.
3. Choose **Jump to** and pick **Halfway**. The field is under a long yellow. Use **Catch up → Mark this time**, close the panel and jump to **Next restart**. Return to **Catch up → Mark** for a recap of that interval. A mark is held in memory until reload. Changing the selected car keeps the same mark.
4. Search for Gounon, a team or a car number. The tower uses the last known driver and searches the full roster of drivers who actually ran. Choose **All** for overall rankings. Click **Gap** in the tower header to switch between gaps to first, intervals and last laps.
5. Use the clock for HH:MM:SS input, arrows to step one minute or the timeline for free seeking. Space plays and pauses outside interactive controls. Playback pauses when the page is hidden. The 24h shortcut goes to elapsed hour 24. **Final results** jumps to the last car across the line, at 24:03:04.694.
6. Select a colored segment to visit the start of a driver stint, a pit entry in **All stops**, or a race log event to jump to its timestamp. Switch the event filter to see all race control messages inside the replay window.

## Custom catch-up windows

Open **Catch up → Custom**. Set **Last watched** in Daytona time (ET), choosing Sat or Sun, or switch the format to elapsed race time. Enter HH:MM or HH:MM:SS on a 24-hour clock. **Through** follows the paused replay cursor until you change it. Choose **Use replay time** to return to that behavior. Select **Apply**. Windows cannot extend into the replay’s future. A timestamp in the story takes you to the underlying moment.

Try Saturday 14:10 through Sunday 08:10 ET for #75 from the default replay position. The two endpoints are both P2. The orange line shows the changes of class position between those times. Red bands mark the five intervals when the car was scored at least a lap down. The longest lasted 30 minutes and 36 seconds. The chart shows every crossing-based position change, while the narrative highlights the largest swings.

The theme uses orange for the selected car, playback controls, trace and chart. Green remains a race signal and a GTD class identifier.

## Lap recoveries

Open **Timing evidence** beneath the position chart for a chronological list. Select a time to jump to the selected car’s crossing. The overnight #75 example shows three pit cycles, one likely wave-around and one on-track recovery. On lap 319 the Mercedes crossed 0.393 seconds ahead of the #4 Corvette after trailing by 0.426 seconds. The sector times place the reversal in sector two.

The engine counts each decrease in the deficit to the **class** leader. A change from three laps down to two counts as a recovery and is marked separately from a return to the lead lap. Repeated dips during stops can produce several recoveries without a net gain. The opening snapshot is a baseline. Only gains after that instant and through the selected end are counted. Earlier crossings provide context even when a recap begins in the middle of a lap. A later crossing can confirm a close pass only once it falls within the replay horizon.

The comparison uses the cars’ physical order. If the selected car completes lap N and is now D laps down, the reference is the first car in class to have completed lap N + D. The two drivers are typically on different lap numbers. The following rules apply in order.

- **Likely wave-around.** A pass-around or final wave-by has commenced under full-course yellow, the selected car stayed out on that lap, and any overlapping leader visit ended before the call. A completion, next procedural stage or restart ends eligibility for this label. This inference can also involve pit strategy. The public messages do not list individual recipients.
- **Pit cycle.** The leader visited pit lane between its preceding crossing and the recovery, including a visit that was still in progress at that preceding crossing. This can happen under green or yellow. The visit might have been for service or a penalty. A lost lap that returns during a stop does not by itself establish a strategic gain.
- **On track.** The same leader and selected car reversed their physical order across consecutive green crossings without a pit visit or driver change. A five-second maximum swing limits false positives from slow or interrupted laps. This conservative heuristic may miss some passes. A sector is given only for a single unambiguous reversal across complete splits. Traffic and driver intent remain unknown.
- **Unclear.** The comparison is incomplete, ambiguous or lacks enough supporting evidence. An unresolved reversal stays here until the other car crosses. A yellow alone cannot establish a wave-around.

The reference replay contains 312 lap gains across the four classes, including 169 returns to the lead lap. The regression tests check all gains, the five #75 cases, partial recoveries, ambiguous cautions and the exact confirmation boundaries.

## Timing assumptions for the 2026 Rolex 24

- Time is integer milliseconds from the actual start at 13:40:27.399 EST on January 24. Pit timestamps roll over midnight. Weather uses the last reported sample. The post-race impound notice falls after the last crossing.
- Replay order uses the starting grid until the first laps, then completed lap count and earliest crossing time. The final screen applies the official classification. Intermediate order is a reconstruction without GPS, live penalty adjudication or running microsectors. A timing change does not necessarily imply an on-track pass.
- Gaps use the last common lap for cars within a lap. A dash suppresses an unavailable or stale gap after a position reversal. Whole-lap deficits reflect completed crossings, so a stopped car's deficit can update one crossing late. The chart compares the same numbered laps even if completed at different times. Time cards include laps later invalidated for awards. Triangles denote isolated slow points above the pace scale. Missing splits stay blank or dashed.
- Each pit visit is counted on entry. The stint clock pauses at pit entry. At exit, the same driver gets credit for lane time if they continue. A handover changes the driver at exit and leaves lane time unassigned. Use these visual stint summaries as estimates. Official minimum drive time calculations can differ. Retired status comes from explicit race control messages. The last recorded driver remains displayed.
- Typical green run is the median of the last five available uninterrupted runs longer than 30 minutes between pit exit and entry or from the start. Two qualifying runs are needed. It does not tell us how much fuel was taken or when the next stop will occur.
- Recaps reconstruct positions at every class crossing and use the same deficit rule as the standings. First and last times come from the selected interval. A period already in progress at the start is counted only within the window. The engine stops counting losses at retirement. Red shading means off the class lead lap, even if only briefly during pit cycles. The text combines selected race control messages and timing evidence. Recovery labels are estimates using the criteria above. Positions can change while cars are in the pits. The gap trend uses up to ten consecutive common green laps without pit crossings or changes of driver, within the chosen interval. It is withheld for remote battles, retirements and insufficient samples. Messages are matched conservatively and references to a second car can be missed. See the unfiltered race control log for context.

## Source layout

| File | Role |
| --- | --- |
| [import_daytona.py](../import_daytona.py) | Validates one or more sessions and writes a snapshot per session. Car numbers stay strings to keep 04 distinct from 4, and 023 distinct from 23. |
| [engine.js](../engine.js) | Reconstructs the running order, gaps, stints, race control events and lap recoveries at a chosen time. |
| [app.js](../app.js) | Handles playback, charts, controls and the catch-up narrative. |
| [car.js](../car.js) | Draws the two generic vehicle silhouettes and the selected car number. |
| [page.html](../page.html) and [style.css](../style.css) | Define the interface and styles. |
| [build.py](../build.py) | Embeds the selected snapshots, scripts, styles, fonts and font notices in one HTML file. |

Replay holds the full session in memory. Broadcast uses the [event model and simulator](events.md) to feed the engine one delivery at a time. Both paths withhold an on-track recovery until both cars have crossed the timing line. The present build has no live data connection.
