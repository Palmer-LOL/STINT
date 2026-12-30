'use strict';
// The simulator and unrestricted replay share the dashboard. Only one race
// projection is bound to the renderer at a time.
const isDemo = typeof demoRace === 'function';
let sessionKey, currentSession, rehearsal, info, drillCar;
function setArchive(data, metadata) {
  archive = data;
  info = metadata;
  currentSession = sessionId(data);
  if (currentSession !== info.id) throw new Error('Mismatched session metadata');
  sessionKey = 'stint:broadcast:v1:' + currentSession;
  fullReplay = simulator = eventLog = broadcast = null;
  awayAnchor = returnRecap = null;
  replayMark = broadcastMark = mark = null;
  broadcastSpeed = replaySpeed = speed = 10;
  remembering = canRemember = !isDemo;
  const source = Math.min(info.feedMs ?? 600000, Math.floor(data.end / 2));
  rehearsal = { source, delay: 30000 };
  t = Math.min(info.previewMs ?? source, data.end);
  num = broadcastCar = data.cars.find((c) => c.n === info.focus)?.n ?? data.cars[0].n;
  other = null;
  const changes = data.cars.filter((c) => c.pits.some(([, b, x, y]) => b !== null && x !== y));
  drillCar = (changes.find((c) => c.n === num) ?? changes[0])?.n;
}
function updateFragment(on) {
  const multi = $('sessionSelect').options.length > 1;
  if (!multi && document.documentElement.dataset.start === 'broadcast') return;
  const hash = (on ? '#broadcast' : '#replay') + (multi ? '/' + currentSession : '');
  try { history.replaceState(null, '', hash); } catch { location.hash = hash; }
}
let archive, fullReplay, eventLog, simulator, broadcast = null;
let remembering = true, canRemember = true, lastSaved = 0;
let replayMark = null, broadcastMark = null, broadcastCar;
let replaySpeed = 10, broadcastSpeed = 10;
let awayAnchor = null, returnRecap = null;

function readSession() {
  try {
    const raw = localStorage.getItem(sessionKey);
    remembering = raw !== 'off';
    if (!raw || !remembering) return null;
    const stored = JSON.parse(raw);
    return stored?.session === currentSession ? stored : null;
  } catch (err) {
    if (!(err instanceof SyntaxError)) canRemember = remembering = false;
    return null;
  }
}
function saveSession(force = true) {
  if (!broadcast || !remembering || !canRemember) return;
  if (!force && performance.now() - lastSaved < 1000) return;
  try {
    localStorage.setItem(sessionKey, JSON.stringify({
      session: currentSession, ...broadcast.state(), mark, car: num, speed, awayAnchor, returnRecap,
    }));
    lastSaved = performance.now();
  } catch {
    canRemember = remembering = false;
  }
}
function openSimulator() {
  const saved = isDemo ? null : readSession();
  // Migrate a saved watch from archives that used only lap-card indexes.
  const watch = saved?.watch;
  if (typeof watch?.id === 'string') {
    const c = archive.cars.find(c => c.n === watch.car);
    const i = c?.drivers.findIndex((_, n) => watch.id === c.n + ':' + n);
    if (c?.roster && i >= 0) watch.id = daytonaDriver(c, c.drivers[i]).driverId;
  }
  eventLog = Array.from(daytonaEvents(archive));
  const start = (state) => new BroadcastSession(currentSession, eventLog, archive.end, state);
  try {
    simulator = start(saved ?? rehearsal);
  } catch (error) {
    if (!saved || !(error instanceof RangeError)) throw error;
    simulator = start(rehearsal);
    return;
  }
  if (isDemo) {
    // Start with the on-screen driver watch shown in the dashboard screenshot.
    const entry = simulator.race.board(simulator.time).ids.get(info.focus);
    simulator.follow(info.focus, entry.c.driverIds[entry.who]);
  }
  if (simulator.race.byNum.has(saved?.car)) {
    broadcastCar = saved.car;
  } else if (!info.focus) broadcastCar = simulator.race.board(simulator.time).all[0].c.n;
  if (Number.isSafeInteger(saved?.mark) && saved.mark >= 0 && saved.mark <= archive.end)
    broadcastMark = saved.mark;
  if (saved?.awayAnchor) awayAnchor = saved.awayAnchor;
  if (saved?.returnRecap && Array.isArray(saved.returnRecap.visits)) returnRecap = saved.returnRecap;
  if ([...$('rate').options].some((x) => +x.value === saved?.speed)) broadcastSpeed = saved.speed;
}
function useMode(on, initial = false) {
  if (!initial) {
    if (on === Boolean(broadcast)) return;
    pause();
    updateFragment(on);
    if (broadcast) {
      broadcastMark = mark;
      broadcastCar = num;
      broadcastSpeed = speed;
    } else {
      replaySpeed = speed;
      replayMark = mark;
    }
  }
  if (on) {
    if (!simulator) openSimulator();
    broadcast = simulator;
    race = broadcast.race;
    t = broadcast.time;
    mark = broadcastMark;
    num = broadcastCar;
    speed = broadcastSpeed;
  } else {
    broadcast = null;
    fullReplay ??= new Replay(archive);
    race = fullReplay;
    mark = replayMark;
    speed = replaySpeed;
  }
  view = race.board(t);
  if (initial && !on && !info.focus)
    num = view.all[0].c.n;
  group = car().cls;
  $('follow').hidden = !on || !drillCar;
  document.querySelector('.stint h2').textContent = race.practice ? 'Driver laps' : 'Driver stints';
  document.querySelector('.log h2').textContent = race.practice ? 'Session log' : 'Race log';
  $('stints').hidden = race.practice;
  $('scope').options[1].text = race.practice ? 'Pit crossings' : 'Pit stops';
  $('scope').options[2].text = archive.rc.length ? 'Race control' : 'Flags';
  $('rate').value = speed;
  $('broadcastMode').setAttribute('aria-pressed', on);
  $('replayMode').setAttribute('aria-pressed', !on);
  $('modeBar').classList.toggle('replay', !on);
  for (const id of ['delayButton', 'setup']) $(id).hidden = !on;
  $('clockLabel').textContent = on ? 'TV · elapsed' : 'Replay · elapsed';
  $('clock').title = on ? 'Jump within the broadcast' : 'Jump to a race time';
  $('query').value = '';
  $('searchBox').hidden = true;
  summaryRange = isDemo ? 10800000 : 3600000;
  customStart = customEnd = null;
  clearOldView();
  options();
  pause();
  invalidate();
  if (on && awayAnchor) awayDialog(awayAnchor);
}
function clearOldView() {
  // A hidden table, tooltip or closed dialog can still contain future text.
  $('hint').hidden = $('hover').hidden = true;
  for (const id of ['body', 'heading', 'hint', 'hover', 'lapRows', 'hours', 'strip'])
    $(id).replaceChildren();
  plotData = null;
  $('graph').width = 0;
  cacheKey = rankKey = chartKey = logKey = '';
  lastScale = lastStrip = '';
}
function bindBroadcast(reset = false) {
  if (race !== broadcast.race || broadcast.time < t || reset) clearOldView();
  race = broadcast.race;
  t = broadcast.time;
  if (broadcast.finished || reset) pause();
  hoverIndex = -1;
  render();
  saveSession(!playing);
}
function ceiling() {
  return broadcast ? broadcast.limit : race.end;
}
function done() {
  return broadcast ? broadcast.finished : t >= race.end;
}
function watchedDriver() {
  const w = broadcast?.watch;
  if (!w) return null;
  if (w.id === null) return 'All changes';
  return race.byNum.has(w.car) ? broadcast.driversFor(w.car).get(w.id) : null;
}
function renderBroadcast() {
  $('driverNotice').hidden = !broadcast?.notice;
  $('returnNow').hidden = !broadcast?.reviewing;
  $('feedStatus').hidden = Boolean(broadcast?.reviewing);
  if (!broadcast?.notice && $('announcement').textContent) $('announcement').textContent = '';
  if (!broadcast) {
    $('feedStatus').textContent = 'Full race available';
    $('follow').querySelector('span').textContent = 'Driver alerts';
    $('follow').setAttribute('aria-label', 'Driver alerts');
    return;
  }
  const b = broadcast;
  $('delayValue').textContent = (b.delay / 1000) + 's';
  $('feedStatus').textContent = b.disconnected ?
    (b.staleFor ? 'Feed lost · ' + Math.ceil(b.staleFor / 1000) + 's stale' : 'Feed lost · buffered') :
    b.buffering ? (playing ? 'Starts in ' : 'Paused · ') + short(b.buffering + 999) :
    b.finished ? 'Simulation complete' : playing ? 'Simulation running' : 'Simulation paused';
  const name = watchedDriver();
  $('follow').setAttribute('aria-pressed', Boolean(b.watch));
  $('follow').querySelector('span').textContent = b.watch ?
    '#' + b.watch.car + (name ? ' · ' + name : ' alerts') : 'Driver alerts';
  $('follow').setAttribute('aria-label', b.watch ?
    'Driver alerts for #' + b.watch.car + (name ? ' · ' + name : '') : 'Driver alerts');
  if (b.notice) {
    const a = b.notice;
    const alert = a.incoming ? a.after + ' took over #' + a.car + ' from ' + a.before :
      a.before + ' handed #' + a.car + ' to ' + a.after;
    const announcement = alert + ' · ' + day(a.at) +
      (b.noticeCount > 1 ? ' · ' + (b.noticeCount - 1) + ' more' : '');
    if ($('announcement').textContent !== announcement) {
      $('announcement').textContent = announcement;
      saveSession();
    }
    $('showCar').textContent = 'View #' + a.car;
  }
}

// A slider always spans the available history. The strip uses the watched
// projection, so an open yellow ends visually at the displayed instant.
let lastScale = '', lastStrip = '';
function renderTimeline() {
  const limit = ceiling();
  $('cursor').max = limit;
  $('cursor').disabled = !limit;
  $('next').disabled = t >= limit;
  $('prev').disabled = t <= 0;
  const pct = (limit ? t / limit * 100 : 0) + '%';
  $('progress').style.width = pct;
  $('knob').style.left = pct;
  const scale = broadcast ? 'b' + Math.floor(limit / 1000) : 'replay';
  if (scale !== lastScale) {
    lastScale = scale;
    const ticks = Array.from({ length: 5 }, (_, i) => Math.floor(limit * i / 4000) * 1000);
    $('hours').innerHTML = [...new Set(ticks)].map((at) => {
      const text = limit < 3600000 ? clock(at).slice(3) : clock(at).slice(0, 5);
      return `<button data-t="${at}" aria-label="Jump to ${clock(at)}">${text}</button>`;
    }).join('');
  }
  const stripKey = [limit, race.yellows.length, race.yellows.at(-1)?.[1], broadcast ? t : 0].join();
  if (stripKey !== lastStrip) {
    lastStrip = stripKey;
    $('strip').innerHTML = !limit ? '' : race.yellows.map(([a, b]) => {
      const end = broadcast ? Math.min(t, b) : b;
      return `<i style="left:${100 * a / limit}%;width:${100 * (end - a) / limit}%"></i>`;
    }).join('');
  }
}

function delayDialog() {
  dialog('Match the broadcast', `
    <form id="sync" class="syncForm">
      <label for="secondsDelay">Broadcast delay in seconds</label>
      <div class="syncInput">
        <button type="button" id="minus" aria-label="One second less">−</button>
        <input type="number" id="secondsDelay" value="${broadcast.delay / 1000}" min="${broadcast.minDelay / 1000}" max="86400" step="0.001" required inputmode="decimal">
        <button type="button" id="plus" aria-label="One second more">+</button>
      </div>
      <div class="choices">${[0, 15, 30, 60, 120].map((n) =>
        `<button type="button" data-delay="${n}">${n}s</button>`).join('')}</div>
      <p>Increase the delay if timing is ahead of the video. Each second here is a second of race time at any playback speed.</p>
      <label for="handoverTiming">Driver changes</label>
      <select id="handoverTiming">
        <option value="video">Match pit exit on video</option>
        <option value="receipt">Replay report timing</option>
      </select>
      <p id="timingHint"></p>
      <p class="readout">Broadcast elapsed <output id="previewTime"></output></p>
      <div class="row"><button class="primary right" type="submit">Apply delay</button></div>
    </form>`);
  const input = $('secondsDelay');
  const timing = $('handoverTiming');
  timing.value = broadcast.timing;
  timing.onchange = () => {
    $('timingHint').textContent = timing.value === 'video'
      ? 'Show a confirmed change when you see the car leave the pits. If confirmation arrives later, show it then.'
      : 'Apply the full broadcast delay after each report arrives, including driver changes.';
  };
  timing.onchange();
  const preview = () => {
    const delay = Math.round(input.valueAsNumber * 1000);
    $('previewTime').textContent = input.validity.valid ?
      clock(Math.max(0, broadcast.source - delay)) : '—';
  };
  function set(n) {
    input.value = Math.round(clamp(n, +input.min, 86400) * 1000) / 1000;
    preview();
  }
  input.oninput = preview;
  $('minus').onclick = () => set(Number(input.value) - 1);
  $('plus').onclick = () => set(Number(input.value) + 1);
  for (const btn of $('sync').querySelectorAll('[data-delay]'))
    btn.onclick = () => set(+btn.dataset.delay);
  preview();
  $('sync').onsubmit = (e) => {
    e.preventDefault();
    const delay = Math.round(input.valueAsNumber * 1000);
    $('dialog').close();
    broadcast.setDelay(delay, timing.value);
    bindBroadcast(true);
  };
}

function simulatorDialog() {
  const elapsed = clock(broadcast.source) + '.' + String(broadcast.source % 1000).padStart(3, '0');
  dialog('Simulator settings', `
    <form class="syncForm" id="configure">
      <label for="sourceTime">Simulated feed time · before delay</label>
      <div class="syncInput"><input id="sourceTime" value="${elapsed}" placeholder="HH:MM:SS" autocomplete="off" required></div>
      <div class="choices"><button type="button" id="gridStart">${race.practice ? 'Session start' : 'Start at grid'}</button><button type="button" id="practiceStart">Practice · ${clock(rehearsal.source)}</button></div>
      <p>Set the source clock for a rehearsal. This can move past your current broadcast. Use HH:MM:SS with optional milliseconds. Your ${broadcast.delay / 1000}s delay still applies.</p>
      <div class="row"><button class="primary right" type="submit">Set feed time</button></div>
    </form>
    ${awaySettings()}
    <div class="sessionPrefs" ${drillCar ? '' : 'hidden'}>
      <b>Connection recovery</b>
      <p class="settingsNote">Interrupt #${esc(drillCar ?? '')}’s first handover in a separate simulation with your ${broadcast.delay / 1000}s delay. Your broadcast stays paused here.</p>
      <div class="choices"><button id="testDrop">Test feed drop</button></div>
    </div>
    ${isDemo ? `<div class="sessionPrefs">
      <b>Fictional race</b>
      <p class="settingsNote">This demo keeps changes in memory. Reset to return to #75 at ${clock(info.previewMs)} elapsed.</p>
      <div class="choices"><button id="resetDemo">Reset demo</button></div>
    </div>` : `<div class="sessionPrefs">
      <label><input id="remember" type="checkbox" ${remembering ? 'checked' : ''} ${canRemember ? '' : 'disabled'}>Remember this broadcast on this device</label>
      <p id="memoryStatus" class="settingsNote" role="status"></p>
      <button id="forget" class="text">Clear saved session</button>
    </div>`}`);
  $('testDrop').onclick = recoveryDialog;
  bindAwaySettings();
  const input = $('sourceTime');
  $('gridStart').onclick = () => { input.value = '00:00:00'; input.setCustomValidity(''); };
  $('practiceStart').onclick = () => { input.value = clock(rehearsal.source); input.setCustomValidity(''); };
  input.oninput = () => input.setCustomValidity('');
  $('configure').onsubmit = (e) => {
    e.preventDefault();
    const match = input.value.trim().match(/^(\d{1,2}):([0-5]\d):([0-5]\d)(?:\.(\d{1,3}))?$/);
    if (!match || Number(match[1]) > 48) {
      input.setCustomValidity('Use HH:MM:SS or HH:MM:SS.mmm.');
      input.reportValidity();
      return;
    }
    const [, h, m, s, frac = ''] = match;
    const at = (+h * 3600 + +m * 60 + +s) * 1000 + Number(frac.padEnd(3, '0'));
    $('dialog').close();
    returnRecap = null;
    broadcast.position(at);
    bindBroadcast(true);
  };
  if (isDemo) {
    $('resetDemo').onclick = () => location.reload();
    return;
  }
  const note = () => {
    $('memoryStatus').textContent = !canRemember ? 'Storage is unavailable. Settings last until you close or reload this page.' :
      remembering ? 'Saves the car, playback position, delay, speed, driver alert and catch-up mark locally. Reload opens paused.' :
      'Saving is off. Only this preference is kept on this device.';
    $('remember').checked = remembering;
    $('remember').disabled = !canRemember;
    if ($('stepAway')) $('stepAway').disabled = !remembering || !canRemember;
  };
  const remember = (enabled) => {
    remembering = enabled;
    if (enabled) saveSession();
    else if (canRemember) {
      try { localStorage.setItem(sessionKey, 'off'); } catch { canRemember = false; }
    }
    note();
  };
  $('remember').onchange = (e) => remember(e.target.checked);
  $('forget').onclick = () => {
    remember(false);
    mark = broadcastMark = null;
    awayAnchor = returnRecap = null;
    broadcast.unfollow();
    renderBroadcast();
    if (canRemember) $('memoryStatus').textContent = 'Saved session cleared. Driver alerts and saving are off. The mark was removed.';
  };
  note();
}

function recoveryDialog() {
  const drill = rehearseHandover(currentSession, eventLog, archive.end, broadcast.delay, drillCar);
  const b = drill.stalled;
  const held = b.race.board(b.time).ids.get(drillCar);
  const stamp = (t) => clock(t) + '.' + String(t % 1000).padStart(3, '0');
  const count = (n) => n.toLocaleString('en-US');
  dialog('Feed drop · #' + drillCar, `
    <div id="drillStatus" class="syncForm" role="status" aria-atomic="true">
      <p class="readout"><b>Feed lost</b><output>${b.staleFor / 1000}s stale</output></p>
      <h3>#${esc(drillCar)} · ${esc(held.driver)} · ${esc(held.state)}</h3>
      <p>The feed stopped mid-handover. ${b.delay ? 'The ' + b.delay / 1000 + 's buffer has run out. ' : ''}Timing is frozen at <b>${stamp(b.time)}</b> with ${count(b.offset)} confirmed events. No change has been announced.</p>
      <p id="recoveryError" hidden></p>
    </div>
    <div class="choices" id="retries">
      <button id="incomplete">Try incomplete feed</button>
      <button id="reconnect" class="primary">Reconnect</button>
    </div>`);
  $('dialog').addEventListener('close', () => {
    if ($('drillStatus')) $('body').replaceChildren();
  }, { once: true });
  function attempt(incomplete) {
    let resumed;
    try {
      resumed = drill.reconnect(incomplete);
    } catch (err) {
      const error = $('recoveryError');
      error.hidden = false;
      error.textContent = err.code === 'DELIVERY_GAP' ?
        'Missing event. The snapshot is unchanged. Reconnect to retry with the complete feed.' :
        'Recovery failed validation. Showing the last confirmed timing.';
      return;
    }
    const r = resumed.recovery, alert = resumed.notice;
    $('drillStatus').innerHTML = `
      <p class="readout"><b>Feed restored</b><output>${stamp(resumed.time)}</output></p>
      <h3 id="drillAlert">${esc(alert.before)} handed #${esc(drillCar)} to ${esc(alert.after)}</h3>
      <p>The handover was confirmed at ${stamp(alert.at)}. Timing resumed from the snapshot at event ${count(r.from)} with the same ${resumed.delay / 1000}s delay.</p>
      <div class="boxes">
        <div>New events<strong>${count(r.to - r.from)}</strong></div>
        <div>Repeats ignored<strong>${r.duplicates}</strong></div>
        <div>Alerts<strong>${resumed.noticeCount}</strong></div>
      </div>
      <p>All ${count(r.to)} events, car histories, race control messages and the alert match an uninterrupted run.</p>`;
    $('retries').innerHTML = '<button id="repeatDrop">Run again</button><button id="returnSession" class="primary">Back to broadcast</button>';
    $('repeatDrop').onclick = recoveryDialog;
    $('returnSession').onclick = () => $('dialog').close();
    $('returnSession').focus();
  }
  $('incomplete').onclick = () => attempt(true);
  $('reconnect').onclick = () => attempt(false);
  $('reconnect').focus();
}

function driverDialog() {
  const c = car();
  const w = broadcast.watch;
  const name = watchedDriver();
  const choices = [...broadcast.driversFor(num)].sort((a, b) => a[1].localeCompare(b[1]));
  const current = w?.car === num ? w.id : c.driverIds[selected.who];
  dialog('Driver alerts', `
    ${w ? `<p>Following <b>${name ? esc(name) + ' · ' : ''}#${esc(w.car)}</b></p>` : ''}
    <form id="watchForm" class="syncForm">
      <label for="watchDriver">Follow a driver or every change on #${esc(num)}</label>
      <select id="watchDriver">
        <option value="" ${current === null ? 'selected' : ''}>Every driver change</option>
        ${choices.map(([id, driver]) => {
          const duplicate = choices.some(([other, d]) => driver === d && other !== id);
          const label = duplicate ? driver + ' · ' + id : driver;
          return `<option value="${esc(id)}" ${current === id ? 'selected' : ''}>${esc(label)}</option>`;
        }).join('')}
      </select>
      <p>${c.roster.length ? 'The entry list is alphabetical. Listed drivers may never take a stint.' :
        'No pre-race list is available. Choose a driver already seen or follow every change.'}</p>
      <p>Alerts appear after a confirmed handover, even while you’re watching another car. Following a driver covers both the start and end of their stint.</p>
      <div class="row">${w ? '<button type="button" id="unfollow" class="text">Stop following</button>' : ''}
      <button id="saveWatch" type="submit" class="primary right">Follow driver</button></div>
    </form>`);
  function apply() {
    $('dialog').close();
    renderBroadcast();
    saveSession();
  }
  const select = $('watchDriver');
  select.onchange = () => { $('saveWatch').textContent = select.value ? 'Follow driver' : 'Follow car'; };
  select.onchange();
  $('watchForm').onsubmit = (e) => {
    e.preventDefault();
    broadcast.follow(num, select.value || null);
    apply();
  };
  if (w) $('unfollow').onclick = () => { broadcast.unfollow(); apply(); };
}
function connectCompanion() {
  $('broadcastMode').onclick = () => useMode(true);
  $('replayMode').onclick = () => useMode(false);
  $('delayButton').onclick = delayDialog;
  $('setup').onclick = simulatorDialog;
  $('follow').onclick = driverDialog;
  $('returnNow').onclick = () => { pause(); seek(broadcast.limit); };
  $('dismiss').onclick = () => { broadcast.dismiss(); renderBroadcast(); saveSession(); };
  $('showCar').onclick = () => choose(broadcast.notice.car, true);
  window.addEventListener('pagehide', () => saveSession());
}
