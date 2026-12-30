'use strict';
// A closed file loses its fragment when reopened from disk. Explicit session
// links still take precedence over the most recent outstanding absence.
function lastAwaySession(entries) {
  let index = 0, latest = -1;
  entries.forEach(({ id }, i) => {
    try {
      const raw = localStorage.getItem('stint:broadcast:v1:' + id);
      if (!raw || raw === 'off') return;
      const a = JSON.parse(raw)?.awayAnchor;
      if (a?.session === id && Number.isSafeInteger(a.since) && a.since > latest) {
        index = i;
        latest = a.since;
      }
    } catch { /* Storage is optional. */ }
  });
  return index;
}

function awaySettings() {
  const unavailable = broadcast.finished ? 'The broadcast has finished.' :
    broadcast.buffering ? 'Wait for the start of the broadcast.' :
    broadcast.reviewing ? 'Choose Back to broadcast to start a break.' : '';
  return `<div class="sessionPrefs" id="awayPrefs">
    <b>While you’re away</b>
    ${unavailable ? `<p class="settingsNote">${unavailable}</p>` : `
      <p class="settingsNote">${isDemo ? 'Simulate an eight-hour break. Your screen stays here until you choose to catch up.' :
        'Step away to save this point and let the feed run on the device clock. You can close this file and reopen it in the same browser. Saving must be on.'}</p>
      <div class="choices">
        ${isDemo ? '' : `<select id="awayRate" aria-label="Feed speed while away">
          <option value="1">1× · Real time</option>
          <option value="60">60× · 1 hour in 1 min</option>
          <option value="900">900× · 8 hours in 32s</option>
        </select><button id="stepAway" class="primary">Step away</button>`}
        <button id="tryOvernight">Try 8 hours</button>
      </div>`}
  </div>`;
}

function bindAwaySettings() {
  if ($('tryOvernight')) $('tryOvernight').onclick = rehearseOvernight;
  if ($('stepAway')) $('stepAway').onclick = () => {
    awayAnchor = AwayFeed.leave(currentSession, broadcast, eventLog, Number($('awayRate').value));
    saveSession();
    if (!remembering || !canRemember) {
      awayAnchor = null;
      $('stepAway').disabled = true;
      $('memoryStatus').textContent = 'Could not save your place. Keep this page open or try the eight-hour rehearsal.';
      return;
    }
    awayDialog(awayAnchor);
  };
}

function rehearseOvernight() {
  const anchor = AwayFeed.leave(currentSession, broadcast, eventLog);
  awayDialog(anchor, anchor.since + 8 * 3600000);
}

function awayDialog(anchor, simulatedNow = null) {
  const quick = simulatedNow !== null;
  const now = () => simulatedNow ?? Date.now();
  let source;
  try {
    source = new AwayFeed(currentSession, eventLog, archive.end, anchor);
    if (anchor.time !== t || anchor.source !== broadcast.source || anchor.delay !== broadcast.delay ||
        anchor.offset !== broadcast.offset) source = null;
  } catch { source = null; }
  dialog(quick ? 'Overnight rehearsal' : 'While you’re away', `
    <div class="syncForm" id="awayDialog">
      <p class="readout">Saved broadcast <output>${clock(t)}</output></p>
      <h3>#${esc(num)} · ${esc(selected.driver)}</h3>
      <p>${quick ? 'Skip ahead eight hours or to the finish, whichever comes first.' :
        'The simulated feed runs at ' + esc(anchor.rate) + '×. You can close the file now. Reopen this copy in the same browser to return here.'}
        The dashboard stays paused. Catch up opens the recap through your delayed broadcast and marks the point you left.</p>
      <p class="readout">Time away on broadcast <output id="awayTime">—</output></p>
      <p id="awayStatus" role="status"></p>
      <div class="choices" id="awayActions">
        ${quick ? '<button id="tryGap">Test missing history</button>' : ''}
        <button id="stayHere">Keep my place</button>
        <button id="catchReturn" class="primary">Catch up</button>
      </div>
    </div>`);
  const modal = $('dialog'), submit = $('catchReturn'), status = $('awayStatus');
  let timer, busy = false;
  function refresh() {
    if (busy || !modal.open) return;
    try {
      const elapsed = source.through(now()) - t;
      $('awayTime').textContent = clock(elapsed);
      submit.disabled = elapsed <= 0;
    } catch {
      submit.disabled = true;
      if ($('tryGap')) $('tryGap').disabled = true;
      status.textContent = source ? 'The device clock moved backwards. Check the time or keep your saved place.' :
        'The saved history does not match this session. Your broadcast has not moved.';
    }
  }
  function cancel() {
    clearInterval(timer);
    awayAnchor = null;
    saveSession();
  }
  function preventClose(event) { if (busy) event.preventDefault(); }
  modal.addEventListener('cancel', preventClose);
  function cleanup() {
    clearInterval(timer);
    modal.removeEventListener('cancel', preventClose);
    modal.removeEventListener('close', cancel);
  }
  modal.addEventListener('close', cancel, { once: true });
  modal.addEventListener('close', cleanup, { once: true });
  $('stayHere').onclick = () => modal.close();
  function recover(gap) {
    if (busy) return;
    busy = true;
    const instant = now();
    const buttons = [...$('awayActions').querySelectorAll('button'), $('close')];
    buttons.forEach(el => { el.disabled = true; });
    status.textContent = 'Checking the missing updates…';
    // Paint the status before rebuilding a long session on slower devices.
    requestAnimationFrame(() => setTimeout(() => {
      if (!modal.open || !$('awayDialog')) {
        buttons.forEach(el => { el.disabled = false; });
        return;
      }
      let result;
      try {
        const batch = source.batch(instant);
        if (gap) {
          if (batch.to === broadcast.offset) throw new Error('No updates to remove');
          batch.packets.splice(Math.floor(batch.packets.length / 2), 1);
        }
        result = source.resume(broadcast, instant, batch);
      } catch {
        status.textContent = 'History incomplete. The dashboard and alerts have not moved. Try again with the full feed or keep your place.';
        submit.textContent = 'Retry full feed';
        return;
      } finally {
        buttons.forEach(el => { el.disabled = false; });
        busy = false;
      }
      cleanup();
      awayAnchor = null;
      simulator = broadcast = result.viewer;
      returnRecap = result.recap;
      mark = broadcastMark = returnRecap.start;
      summaryRange = -1;
      bindBroadcast(true);
      catchUp();
      $('close').focus();
    }, 0));
  }
  if ($('tryGap')) $('tryGap').onclick = () => recover(true);
  submit.onclick = () => recover(false);
  refresh();
  if (!quick && source) timer = setInterval(refresh, 500);
  $('stayHere').focus();
}

// Reconstruct names and timestamps from visible facts. Saved preferences
// contain just the visit IDs, the watch and the two ends of this interval.
function returnPanel(c, { start, t: end, prev, now }) {
  const recap = returnRecap;
  if (!broadcast || !recap || recap.start !== start || recap.end !== end || end > t) return '';
  const changes = c.handovers.filter(e => e.at > start && e.at <= end);
  const watch = recap.watch;
  const watched = watch && race.byNum.get(watch.car);
  let alerts = '';
  if (watched) {
    const visits = new Set(recap.visits);
    const missed = watched.handovers.filter(e => visits.has(e.visit) && e.at <= end);
    const name = watch.id === null ? '' : broadcast.driversFor(watch.car).get(watch.id);
    const who = esc((name ? name + ' · ' : '') + '#' + watch.car);
    alerts = missed.length ? `<details id="missedAlerts">
      <summary>${missed.length} missed alert${missed.length === 1 ? '' : 's'} · ${who}</summary>
      ${missed.map(e => `<div>${timeLink(e.at)} ${esc(e.before)} → ${esc(e.after)}</div>`).join('')}
    </details>` : `<p>No new alerts for ${who}.</p>`;
  }
  const laps = now.n - prev.n;
  const back = changes.length > 1 && prev.who === now.who && prev.driver &&
    !['Retired', 'Not running', 'DNS'].includes(now.state);
  return `<section id="returnPanel">
    <span class="eyebrow">While you were away · ${intervalTime(end - start)}</span>
    <p><b>${laps} lap${laps === 1 ? '' : 's'}</b>${race.usesLapDrivers ? '' :
      ' · <b>' + changes.length + ' driver change' + (changes.length === 1 ? '' : 's') + '</b>'} for #${esc(c.n)}</p>
    ${back ? '<p>' + esc(prev.driver) + ' was back in the car when you returned.</p>' : ''}
    ${alerts}
    <button class="intext" data-t="${start}">Revisit ${clock(start)} elapsed</button>
  </section>`;
}
