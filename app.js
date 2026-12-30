'use strict';
const $ = (id) => document.getElementById(id);
const icon = (name) => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const esc = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const pad = (n) => String(n).padStart(2, '0');
const clock = (t) =>
  [Math.floor(t / 3600000), Math.floor(t / 60000) % 60, Math.floor(t / 1000) % 60]
    .map(pad)
    .join(':');
const short = (t) => (t >= 3600000 ? clock(t) : clock(t).slice(3));
const seconds = (t) => (Math.abs(t) / 1000).toFixed(3);
const lap = (t) =>
  t == null
    ? '—'
    : t >= 3600000
      ? clock(t)
      : Math.floor(t / 60000) + ':' + seconds(t % 60000).padStart(6, '0');
const signed = (m) => (m < 0 ? '−' : '+') + seconds(m);
const colors = {
  All: '#d7e0ed',
  GTP: '#e9eef7',
  LMP2: '#72b8ff',
  GTDPRO: '#ff8088',
  GTD: '#67dcaf',
  P3: '#72b8ff',
  GTDX: '#ff8088',
  GSX: '#67dcaf',
};
const label = (k) => (k === 'GTDPRO' ? 'GTD Pro' : k);
const carColors = ['#ff8a33', '#ab99fe', '#65d5ee', '#f9d063', '#f089ac', '#8faefb'];
const localDate = (offset) => new Date(Date.parse(info.date + 'T00:00:00Z') + offset * DAY);
const weekday = (offset) => localDate(offset).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' });
const day = (t) =>
  weekday(Math.floor((race.localStart + t) / DAY)) +
  ' ' +
  clock((race.localStart + t) % 86400000) +
  ' ET';
const flagNames = { GF: 'Green flag', FCY: 'Full course yellow', FF: 'Checkered flag', RED: 'Red flag', UNKNOWN: 'Awaiting flag' };
const numSort = (a, b) => Number(a.n) - Number(b.n) || a.n.localeCompare(b.n);
let race,
  view,
  selected,
  group,
  num,
  other,
  mode = 'pace',
  col = 0;
let t = 0,
  speed = 10,
  playing = false,
  lastFrame,
  cacheKey = '',
  rankKey = '',
  chartKey = '',
  logKey = '',
  mark = null;
let hoverIndex = -1,
  plotData = null,
  summaryRange = 3600000;
function car() {
  return race.byNum.get(num);
}
function rankList() {
  return group === 'All' ? view.all : view.classes[group];
}
function gapText(a, b) {
  if (race.practice && !a.bestMs) return '—';
  if (a === b) return 'Leader';
  const gap = race.gap(a, b);
  if (!gap) return '—';
  return gap.laps ? (gap.laps < 0 ? '−' : '+') + Math.abs(gap.laps) + 'L' : signed(gap.ms);
}
function seek(value) {
  const time = clamp(Math.round(value), 0, ceiling());
  if (broadcast) {
    broadcast.seek(time);
    bindBroadcast();
  } else {
    t = time;
    hoverIndex = -1;
    render();
  }
  if (!playing || done()) pause();
}
function pause() {
  playing = false;
  $('toggle').innerHTML = icon(done() ? 'history' : 'play');
  const action = done() ? 'Restart' : 'Play';
  $('toggle').setAttribute('aria-label', action + (broadcast ? ' broadcast' : ' replay'));
  renderBroadcast();
  saveSession();
}
function toggle() {
  if (playing) {
    pause();
    return;
  }
  if (done()) {
    if (broadcast) {
      broadcast.position(0);
      bindBroadcast(true);
    } else seek(0);
  }
  playing = true;
  $('toggle').innerHTML = icon('pause');
  $('toggle').setAttribute('aria-label', broadcast ? 'Pause broadcast' : 'Pause replay');
  renderBroadcast();
  lastFrame = performance.now();
}
function tick() {
  const now = performance.now();
  if (playing && now - lastFrame >= 125) {
    // Carry fractional race milliseconds into the next frame.
    const delta = Math.floor((now - lastFrame) * speed);
    lastFrame += delta / speed;
    if (broadcast) {
      broadcast.advance(delta);
      bindBroadcast();
    } else seek(t + delta);
  }
  requestAnimationFrame(tick);
}
function options() {
  const c = car();
  const list = race.cars.filter((v) => v.cls === c.cls && v !== c).sort(numSort);
  if (!list.some((v) => v.n === other)) other = view.classes[c.cls].find((x) => x.c !== c)?.c.n ?? null;
  document.querySelector('[data-mode="gap"]').hidden = race.practice || !other;
  if (!other && mode === 'gap') {
    mode = 'pace';
    for (const btn of document.querySelectorAll('[data-mode]'))
      btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
  }
  $('other').innerHTML = list
    .map((v) => `<option value="${v.n}">#${v.n} · ${esc(v.team)}</option>`)
    .join('');
  $('other').value = other;
  $('machine').innerHTML = machine(c);
  $('scope').options[0].text = '#' + num + ' + flags';
  const classes = ['All', ...new Set(race.cars.map((v) => v.cls))];
  $('tabs').innerHTML = classes.map((id) => [id, colors[id] ?? '#cbd5e1'])
    .map(
      ([id, color]) =>
        `<button data-group="${esc(id)}" aria-pressed="${id === group}" style="--class:${color}">${id !== 'All' ? '<i class="dot"></i>' : ''}${esc(label(id))}</button>`,
    )
    .join('');
}
function choose(n, viaSearch = false) {
  const same = car()?.cls === race.byNum.get(n).cls;
  const old = num;
  num = n;
  saveSession();
  if (viaSearch && ($('query').value.trim() || group !== 'All')) group = car().cls;
  if (!same || other === n) other = same ? old : null;
  $('searchBox').hidden = true;
  $('query').value = '';
  options();
  invalidate();
  if (viaSearch) {
    const list = $('rank'),
      sel = list.querySelector('[aria-pressed=true]');
    if (sel) {
      const dx = sel.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (dx < 0 || dx + sel.offsetHeight > list.clientHeight)
        list.scrollTop += dx - list.clientHeight / 2;
    }
    if (innerWidth <= 740) window.scrollTo({ top: 0, behavior: 'instant' });
  }
}
function invalidate() {
  cacheKey = rankKey = chartKey = logKey = '';
  hoverIndex = -1;
  render();
}
function renderRank() {
  const query = $('query').value.trim().toLowerCase().replace(/^#/, '');
  const list = query
    ? view.all.filter((s) =>
        [s.c.n, s.c.model, s.c.team, ...s.c.drivers].some((v) => v.toLowerCase().includes(query)),
      )
    : rankList();
  $('field').textContent = list.length;
  const all = group === 'All' || !!query;
  const key = [
    group,
    num,
    col,
    query,
    t >= race.officialAt,
    ...list.map((a) => a.c.n + '.' + a.n + a.state + a.who),
  ].join('|');
  if (rankKey === key) return;
  rankKey = key;
  $('order').textContent = [race.practice ? 'Best' : 'Gap', 'Int', 'Last lap'][col];
  $('order').title = race.practice ? 'Switch between best lap, interval and last lap' : 'Switch between leader gap, interval and last lap';
  const lastFocus = document.activeElement?.dataset.car;
  $('rank').innerHTML =
    list
      .map((a) => {
        const c = a.c,
          place = all ? a.overall : a.pos,
          order = all ? view.all : view.classes[c.cls];
        const interval =
          race.practice && col === 0 ? lap(a.bestMs) : col === 2 ? lap(a.last?.[1]) : gapText(a, order[col === 1 ? Math.max(0, place - 2) : 0]);
        const inactive = ['Retired', 'DNS', 'Not running'].includes(a.state);
        const tag = { 'In pits': 'PIT', 'No crossing': '—', Finished: 'FIN' }[a.state] || '';
        return `<button class="entrant ${inactive ? 'dim' : ''}" data-car="${c.n}" style="--class:${colors[c.cls] ?? '#cbd5e1'}" aria-pressed="${num === c.n}" title="${esc(c.team)} · ${esc(label(c.cls))} · ${a.n} laps · ${esc(c.drivers.join(', '))}"><span class="p">${a.state === 'DNS' || (race.practice && !a.bestMs) ? '—' : place}</span><span class="plate">${c.n}</span><span><b>${esc(a.driver)}${tag ? '<em>' + tag + '</em>' : ''}</b><small>${esc(c.team)}</small></span><span class="interval">${inactive ? a.state : interval}</span></button>`;
      })
      .join('') || '<div class="empty">No entries match. Try a driver surname or car number.</div>';
  if (lastFocus)
    $('rank')
      .querySelector('[data-car="' + lastFocus + '"]')
      ?.focus({ preventScroll: true });
}
function render() {
  view = race.board(t);
  selected = view.ids.get(num);
  const s = selected,
    c = s.c,
    f = view.flag,
    field = view.classes[c.cls],
    dname = s.driver;
  renderTimeline();
  renderBroadcast();
  $('time').textContent = clock(t);
  $('day').textContent = day(t);
  $('cursor').value = t;
  $('cursor').setAttribute('aria-valuetext', clock(t) + ' elapsed');
  $('status').style.color = { GF: '#61dfad', FCY: '#f3c84f', FF: '#f1f1f1', RED: '#ff8088' }[f] ?? '#c1cad5';
  const status = broadcast?.buffering ? (race.practice ? 'Waiting' : 'On grid') : t >= race.officialAt ? 'Final results' : flagNames[f];
  $('status').innerHTML = icon('flag') + status;
  $('wx').innerHTML = view.wx
    ? icon('temp') +
      'Air <b>' +
      view.wx[1] +
      '°F</b><span>Track &nbsp;<b>' +
      view.wx[2] +
      '°F</b></span>'
    : '';
  renderRank();
  const key = [num, s.n, s.who, s.state, s.pos, f, s.seen, s.overall, t >= race.officialAt].join();
  if (cacheKey !== key) {
    cacheKey = key;
    $('selected').innerHTML =
      `<div class="row tags"><span class="pill" style="--class:${colors[c.cls] ?? '#cbd5e1'}">${esc(label(c.cls).toUpperCase())}</span><span class="eyebrow">${s.state} · ${s.n} laps</span></div><h2><span class="num">#${num}</span>${esc(dname)}</h2><p>${esc(c.team)}<span>·</span><b style="font-weight:400">${esc(c.model)}</b></p>`;
  }
  const stat = (name, value, cls = '') =>
    `<div><span class="eyebrow">${name}</span><b class="${cls}">${value}</b></div>`;
  $('stats').innerHTML =
    stat('Class pos.', (s.state === 'DNS' || (race.practice && !s.bestMs) ? '—' : 'P' + s.pos) +
      '<small> / ' + field.length + '</small>', 'accent') +
    stat('Class gap', gapText(s, field[0])) +
    stat('Last lap', lap(s.last?.[1])) +
    (race.practice
      ? stat('Best lap', lap(s.bestMs)) + stat('Laps', s.n)
      : stat('Pit visits', s.seen) + stat('Driver stint', ['DNS', 'Not running', 'Last recorded'].includes(s.state) ? '—' : clock(s.stint)));
  const cmp = view.ids.get(other);
  const ck = [key, other, cmp?.n, cmp?.who, mode, $('length').value].join();
  if (chartKey !== ck) {
    chartKey = ck;
    buildChart(cmp);
  }
  renderStint(s);
  const scope = $('scope').value;
  const lk = [num, scope, race.practice ? s.n : 0, s.seen, s.who, s.state, countAt(race.rc, t), f].join();
  if (logKey !== lk) {
    logKey = lk;
    $('events').innerHTML = stories(race.events(c, 0, t, scope));
    $('events').scrollTop = 0;
  }
}
function renderStint(s) {
  const c = s.c;
  if (race.practice) {
    const rows = new Map();
    for (const row of c.laps.slice(0, s.n)) {
      const stats = rows.get(row[2]) ?? { count: 0, best: Infinity };
      stats.count++;
      stats.best = Math.min(stats.best, row[1]);
      rows.set(row[2], stats);
    }
    $('stint').innerHTML = [...rows].map(([i, x]) =>
      `<div class="dr row">${esc(c.drivers[i])}<span class="right">${x.count} laps · ${lap(x.best)}</span></div>`).join('') +
      '<div class="note">Fastest recorded laps by driver. Official times can exclude invalid laps.</div>';
    return;
  }
  const times = c.drivers.map(() => 0);
  let stack = '';
  for (const [a, b, i] of c.runs) {
    if (a > t) break;
    const length = Math.max(0, Math.min(s.stintUntil, b) - a);
    times[i] += length;
    if (length)
      stack += `<button style="background:${carColors[i]};flex:${length}" title="${esc(c.drivers[i])} · ${clock(a)} → ${clock(Math.min(s.stintUntil, b))}" aria-label="Go to ${esc(c.drivers[i])} at ${clock(a)}" data-t="${a}"></button>`;
  }
  const markCurrent = !['Retired', 'Finished', 'In pits', 'DNS', 'Not running', 'Last recorded'].includes(s.state);
  const typical = race.typicalRun(c, t);
  const last = s.c.pits[s.seen - (s.state === 'In pits' ? 2 : 1)];
  const latest = Number.isFinite(last?.[1]) ? lap(last[1] - last[0]) : '—';
  if (s.state === 'DNS') {
    $('stint').innerHTML = '<p class="empty">Did not start.</p>';
    return;
  }
  $('stint').innerHTML =
    `<div class="stack">${stack}</div>` +
    times
      .map(
        (v, i) =>
          `<div class="dr row"><i class="dot" style="--class:${carColors[i]}"></i>${esc(c.drivers[i])} ${i === s.who && markCurrent ? '<small class="accent">Driving</small>' : ''}<span class="right">${clock(v)}</span></div>`,
      )
      .join('') +
    `<div class="note"><span>Last pit lane time <b>${latest}</b></span><span title="Median of the last five qualifying green runs">Typical green run <b>${typical ? short(typical) : '—'}</b></span></div>`;
}
function stories(items) {
  return (
    items
      .map((e) => {
        let sym = 'flag',
          main = flagNames[e.kind],
          style = '';
        switch (e.kind) {
          case 'rc':
            sym = 'info';
            main = esc(e.message);
            style = '#9dacbf';
            break;
          case 'FCY':
            style = '#f3c84f';
            break;
          case 'GF':
            style = '#69dcac';
            break;
          case 'FF':
            style = 'white';
            break;
          case 'swap':
            sym = 'swap';
            main = esc(e.before) + ' → ' + esc(e.after) + ' <b>· ' + lap(e.duration) + '</b>';
            style = '#b3a2ff';
            break;
          case 'pit-crossing':
            sym = 'pit';
            main = 'Timing line crossed in pit lane';
            break;
          case 'entry':
            sym = 'pit';
            main = 'Entered pit lane · Visit ' + e.index;
            break;
          case 'pit':
            sym = 'pit';
            main = 'Pit exit · ' + esc(e.after) + ' <b>· ' + lap(e.duration) + '</b>';
            break;
        }
        return `<button class="story" data-t="${e.at}" title="Go to ${day(e.at)}"><time>${clock(e.at)}</time><span style="display:flex;--ink:${style || '#ff8a33'}">${icon(sym)}</span><span>${main}</span></button>`;
      })
      .join('') || '<div class="empty">No matching events in this interval.</div>'
  );
}

function buildChart(b) {
  const a = selected;
  const length = Number($('length').value);
  const last = mode === 'gap' ? Math.min(a.n, b.n) : a.n;
  const first = Math.max(1, last - length + 1);
  const carLabel = (s) => {
    const part = s.c.laps.slice(first - 1, Math.min(last, s.n));
    const names = new Set(part.map((l) => l[2]));
    const driver =
      names.size > 1 ? 'Multiple drivers' : s.c.drivers[part[0]?.[2] ?? s.who].split(' ').at(-1);
    return '#' + s.c.n + ' · ' + driver;
  };
  $('line1').textContent = carLabel(a);
  for (const option of $('other').options) {
    option.textContent = option.selected
      ? carLabel(b)
      : '#' + option.value + ' · ' + race.byNum.get(option.value).team;
  }
  $('versus').hidden = !b || mode === 'table';
  $('plot').hidden = mode === 'table';
  $('lapRows').hidden = mode !== 'table';
  $('hover').hidden = true;
  $('trend').textContent = '';
  $('caption').textContent = '';
  const rows = [];
  for (let i = first; i <= last; i++) {
    const u = a.c.laps[i - 1],
      v = b && i <= b.n ? b.c.laps[i - 1] : null;

    rows.push({ i, u, v, delta: v ? u[0] - v[0] : null });
  }
  if (mode === 'table') {
    const sector = (x) => (x == null ? '—' : seconds(x));
    $('lapRows').innerHTML =
      '<div class="tableRow"><span>Lap</span><span>Time</span><span>S1</span><span>S2</span><span>S3</span></div>' +
      rows
        .reverse()
        .map(
          ({ u, i }) =>
            `<button class="tableRow" data-t="${u[0]}"><span>${i}${u[6] ? ' P' : ''}</span><span>${lap(u[1])}</span><span>${sector(u[3])}</span><span>${sector(u[4])}</span><span>${sector(u[5])}</span></button>`,
        )
        .join('');
    $('caption').textContent = rows.length
      ? 'Sector times in seconds. P marks a pit-lane crossing. Select a lap to jump.'
      : 'Waiting for the first lap.';
    return;
  }
  $('noData').hidden = rows.length > 0;
  $('noData').textContent =
    mode === 'gap'
      ? 'Waiting for both cars to complete a lap.'
      : 'Waiting for the first completed lap.';
  const isGap = mode === 'gap';
  let values = rows.flatMap((r) =>
    isGap ? [r.delta] : [r.u[1], r.v?.[1]].filter((x) => x != null),
  );
  // Respect the pace of long caution laps. Clip isolated large pit outliers only.
  const baseline = median(values);
  const visible =
    values.length >= 6 && !isGap ? values.filter((v) => v <= baseline * 1.18) : values;
  const lo = Math.min(...visible),
    hi = Math.max(...visible);
  const padY = Math.max(200, (hi - lo) * 0.12);
  const top = hi + padY,
    bottom = lo - padY;
  const paired = rows.filter((r) => r.v);
  if (paired.length) {
    const r = paired.at(-1);
    $('trend').textContent =
      (isGap ? 'At line' : 'Lap ' + r.i) + '  ' + signed(isGap ? r.delta : r.u[1] - r.v[1]) + ' s';
  }
  if (rows.length)
    $('caption').textContent =
      (isGap
        ? 'Same-lap crossing gap in seconds. Negative means #' + num + ' is ahead.'
        : 'Lap time by lap number.' +
          (values.length > visible.length ? ' Triangles mark slow laps above scale.' : '')) +
      ' Select a point to jump.';
  plotData = { rows, top, bottom, isGap };
  draw();
}
function draw() {
  if (!plotData || mode === 'table') return;
  const { rows, top, bottom, isGap } = plotData;
  const canvas = $('graph'),
    { width: w, height: h } = canvas.getBoundingClientRect();
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  if (!rows.length) return;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const left = isGap ? 58 : 54,
    right = w - 13,
    H = h - 26;
  const x = (i) => left + (right - left) * (rows.length === 1 ? 0.5 : i / (rows.length - 1));
  const y = (v) => Math.max(7, 7 + ((top - v) / (top - bottom)) * (H - 7));
  const stroke = (col, weight = 1) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = weight;
    ctx.stroke();
  };
  plotData.at = (px) =>
    clamp(Math.round(((px - left) / (right - left)) * (rows.length - 1)), 0, rows.length - 1);
  ctx.font = '11px DM, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const value = bottom + ((top - bottom) * i) / 4,
      py = y(value);
    ctx.beginPath();
    ctx.moveTo(left, py);
    ctx.lineTo(right, py);
    ctx.setLineDash([3, 4]);
    stroke('#343b45');
    ctx.fillStyle = '#99a5b6';
    const fmt = isGap
      ? (value / 1000).toFixed(Math.abs(value) >= 1000e3 ? 0 : 1)
      : lap(Math.max(0, Math.round(value / 100) * 100)).replace(/\.\d\d\d$/, (v) => v.slice(0, 2));
    ctx.fillText(fmt, left - 10, py, 48);
  }
  ctx.setLineDash([]);
  if (isGap && bottom < 0 && top > 0) {
    ctx.beginPath();
    ctx.moveTo(left, y(0));
    ctx.lineTo(right, y(0));
    stroke('#9b9ea8');
  }
  const skip = Math.max(1, Math.ceil(rows.length / Math.max(1, Math.floor((right - left) / 39))));
  ctx.textAlign = 'center';
  rows.forEach((r, j) => {
    if ((rows.length - 1 - j) % skip === 0) {
      ctx.fillStyle = '#99a5b6';
      ctx.fillText(r.i, x(j), h - 8);
    }
  });
  const series = (get, color, shade) => {
    const points = rows.map(get);
    let i = points.findIndex((v) => v != null);
    if (i < 0) return;
    const last = points.findLastIndex((v) => v != null);
    ctx.beginPath();
    for (let j = i; j <= last; j++) ctx.lineTo(x(j), y(points[j]));
    ctx.lineJoin = 'round';
    stroke(color, 2.1);
    if (shade) {
      ctx.lineTo(x(last), H);
      ctx.lineTo(x(i), H);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, color + '2f');
      grad.addColorStop(1, color + '02');
      ctx.fillStyle = grad;
      ctx.fill();
    }
    for (let j = i; j <= last; j++) {
      const px = x(j),
        py = y(points[j]);
      ctx.beginPath();
      if (points[j] > top) {
        ctx.moveTo(px, 1);
        ctx.lineTo(px + 5, 9);
        ctx.lineTo(px - 5, 9);
        ctx.closePath();
      } else
        ctx.arc(
          px,
          py,
          j === hoverIndex || j === last ? 4.6 : rows.length < 35 ? 3 : 1.5,
          0,
          Math.PI * 2,
        );
      ctx.fillStyle = color;
      ctx.fill();
      if (rows.length < 35 || j === last || j === hoverIndex) stroke('#14181f', 1.25);
    }
  };
  if (!isGap) series((r) => r.v?.[1], '#b19bff', false);
  series((r) => (isGap ? r.delta : r.u[1]), '#ff8a33', true);
  const r = rows[hoverIndex];
  if (r) {
    const px = x(hoverIndex);
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, H);
    stroke('#e6f4ff77');
    $('hover').innerHTML =
      `Lap ${r.i} · ${clock(r.u[0])}<br><span class="accent">#${num} &nbsp;${lap(r.u[1])}</span><br><span style="color:var(--purp)">#${other} &nbsp;${lap(r.v?.[1])}</span>${r.v ? '<br>Gap ' + signed(r.delta) + 's' : ''}`;
    $('hover').hidden = false;
    $('hover').style.left =
      (px > w / 2 ? Math.max(0, px - $('hover').offsetWidth - 10) : px + 10) + 'px';
    $('hover').style.top = '12px';
  } else $('hover').hidden = true;
}
function point(e) {
  return plotData?.rows.length
    ? plotData.at(e.clientX - $('graph').getBoundingClientRect().left)
    : -1;
}
$('graph').onpointermove = (e) => {
  hoverIndex = point(e);
  draw();
};
$('graph').onpointerleave = () => {
  hoverIndex = -1;
  draw();
};
$('graph').onclick = (e) => {
  const r = plotData?.rows[point(e)];
  if (r) {
    pause();
    seek(mode === 'gap' ? Math.max(r.u[0], r.v[0]) : r.u[0]);
  }
};
new ResizeObserver(() => draw()).observe($('graph'));
function dialog(title, html) {
  pause();
  $('heading').textContent = title;
  $('body').innerHTML = html;
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop = 0;
}
// A null end follows playback. All stored values stay on the elapsed race clock.
let customStart = null,
  customEnd = null,
  timeBasis = 'local';
const DAY = 86400000;
const stamp = (at, abbrev = false) => {
  const n = race.localStart + at;
  const hour = clock(n % DAY);
  return weekday(Math.floor(n / DAY)) + ' ' + (abbrev ? hour.slice(0, 5) : hour);
};
function recapRange() {
  if (summaryRange === -2) return [customStart, customEnd ?? t];
  if (summaryRange === -1) return [mark, t];
  return [Math.max(0, t - summaryRange), t];
}
function rangeEditor(start, end) {
  const local = timeBasis === 'local';
  const field = (name, title, time) => {
    const tod = local ? race.localStart + time : time;
    const date = local
      ? `<select id="${name}Day" aria-label="${title} day">${Array.from({ length: Math.floor((race.localStart + archive.end) / DAY) + 1 }, (_, i) =>
        `<option value="${i}" ${Math.floor(tod / DAY) === i ? 'selected' : ''}>${weekday(i)}</option>`).join('')}</select>`
      : '';
    return `<div class="when"><label for="${name}">${title}</label><div class="row">${date}<input id="${name}" type="text" aria-label="${title}" spellcheck="false" autocomplete="off" placeholder="HH:MM:SS" value="${clock(local ? tod % DAY : tod)}"></div></div>`;
  };
  return `<form id="windowForm">
    <div class="row timebasis"><label for="basis">Time format</label>
    <select id="basis" class="right"><option value="local">Daytona (ET)</option><option value="elapsed" ${!local ? 'selected' : ''}>Race elapsed</option></select></div>
    <div class="rangegrid">${field('fromTime', 'Last watched', start)}${field('toTime', 'Through', end)}</div>
    <div class="row applyrow"><button type="button" class="text" id="throughNow">Use ${broadcast ? 'broadcast' : 'replay'} time</button><button class="primary right" type="submit">Apply</button></div>
    <div id="windowError" role="alert"></div></form>`;
}
function bindWindowEditor(start, end) {
  let follow = customEnd === null;
  const read = (name) => {
    const value = $(name).value.trim();
    if (!/^\d{1,2}:[0-5]\d(?::[0-5]\d)?$/.test(value))
      throw Error('Use a 24-hour time, such as 22:15 or 22:15:30.');
    const [h, m, s = 0] = value.split(':').map(Number);
    const local = timeBasis === 'local';
    if (local && h >= 24) throw Error('Choose a time from 00:00 to 23:59:59.');
    const offset = local ? Number($(name + 'Day').value) * DAY - race.localStart : 0;
    const time = (h * 3600 + m * 60 + s) * 1000 + offset;
    const old = name === 'fromTime' ? start : end;
    // Preserve sub-second precision when the user leaves a displayed time unchanged.
    if (time <= old && old - time < 1000) return old;
    if (time < 0 && time > -1000) return 0;
    if (time < 0) throw Error('The session began ' + day(0) + '.');
    if (time > t)
      throw Error((broadcast ? 'The broadcast' : 'The replay') + ' has only reached ' + day(t) + ' (' + clock(t) + ' elapsed).');
    return time;
  };
  const dirty = () => {
    $('recap').hidden = true;
    $('windowError').textContent = 'Enter HH:MM or HH:MM:SS and apply to update.';
  };
  const apply = (basis) => {
    try {
      const a = read('fromTime'),
        b = follow ? t : read('toTime');
      if (a >= b)
        throw Error(
          'Last watched must be earlier than Through. Check the day if you crossed midnight.',
        );
      customStart = a;
      customEnd = follow ? null : b;
      timeBasis = basis;
      catchUp();
    } catch (e) {
      $('basis').value = timeBasis;
      $('windowError').textContent = e.message;
      $('recap').hidden = true;
    }
  };
  for (const name of ['fromTime', 'toTime']) {
    const edit = () => {
      if (name === 'toTime') follow = false;
      dirty();
    };
    $(name).oninput = edit;
    if ($(name + 'Day')) $(name + 'Day').onchange = edit;
  }
  $('basis').onchange = (e) => apply(e.target.value);
  $('windowForm').onsubmit = (e) => {
    e.preventDefault();
    apply(timeBasis);
  };
  $('throughNow').onclick = () => {
    follow = true;
    const n = t + (timeBasis === 'local' ? race.localStart : 0);
    $('toTime').value = clock(timeBasis === 'local' ? n % DAY : n);
    if ($('toTimeDay')) $('toTimeDay').value = String(Math.floor(n / DAY));
    dirty();
  };
}
function intervalTime(ms) {
  const total = Math.round(ms / 1000);
  if (!total) return 'less than a second';
  return [Math.floor(total / 3600) + 'h', Math.floor((total % 3600) / 60) + 'm', (total % 60) + 's']
    .filter((x) => x[0] !== '0')
    .join(' ');
}
const downText = (n) => (n === 1 ? 'one lap' : n + ' laps');
function timeLink(at) {
  return `<button class="intext" data-t="${at}" title="Jump to ${day(at)}">${clock((race.localStart + at) % DAY)} ${weekday(Math.floor((race.localStart + at) / DAY))}</button>`;
}
const recoveryTypes = {
  pit: ['Pit cycle', 'Pit cycles'],
  wave: ['Likely wave-around', 'Likely wave-arounds'],
  track: ['On track', 'On track'],
  unclear: ['Unclear', 'Unclear'],
};
function recoveryEvidence(e) {
  if (e.kind === 'wave') {
    const phase = e.wave.final ? 'final wave-by' : 'pass-around';
    return `Race control started the ${phase} ${seconds(e.at - e.wave.time)} s earlier. ${e.leaderPitted ? `#${e.leader} pitted while #${num} stayed out.` : `#${num} stayed out under yellow.`}`;
  }
  if (e.kind === 'pit') {
    const context = e.yellow ? ' under yellow' : '';
    if (e.inPitGap != null && e.inPitGap < 5000)
      return `#${num} crossed ${seconds(e.inPitGap)} s before class leader #${e.leader} crossed in pit lane${context}.`;
    if (e.inLane)
      return `Class leader #${e.leader} entered the pits ${seconds(e.at - e.entry)} s before this crossing${context}.`;
    return `Class leader #${e.leader} was on its out lap when #${num} crossed the line${context}.`;
  }
  if (e.kind === 'track') {
    const point = e.sector ? ` in sector ${e.sector}` : '';
    return `#${num} went from <b>${seconds(e.behind)} s behind</b> ${esc(e.rivalDriver)} in #${e.leader} to <b>${seconds(e.ahead)} s ahead</b> on the road. The order flipped${point} under green. Neither car pitted.`;
  }
  if (e.reason === 'pending')
    return 'Waiting for the next class leader crossing to confirm the change.';
  if (e.reason === 'caution')
    return 'The timing changed under yellow without a clear link to a pit stop or wave-around.';
  return 'The class deficit shrank, but the available crossings do not establish why.';
}
function recoveryPanel(events) {
  if (!events.length) return '';
  const counts = Object.entries(recoveryTypes)
    .map(([kind, labels]) => {
      const n = events.filter((e) => e.kind === kind).length;
      return n ? `<span data-kind="${kind}"><b>${n}</b> ${labels[n === 1 ? 0 : 1]}</span>` : '';
    })
    .join('');
  const list = events
    .map((e) => {
      const result = e.down ? `${e.from} → ${e.down} down` : 'Lead lap';
      return `<li data-kind="${e.kind}">
       <div>${timeLink(e.at)}<strong>${recoveryTypes[e.kind][0]}</strong><span>${result}</span></div>
       <div class="who">${esc(e.driver)} · Lap ${e.lap}</div>
       <p>${recoveryEvidence(e)}</p>
     </li>`;
    })
    .join('');
  return `<details id="recoveries">
    <summary><span class="row"><span class="eyebrow">Lap recoveries · ${events.length}</span><span class="right">Timing evidence</span></span>
    <span class="tally">${counts}</span></summary>
    <ol>${list}</ol>
    <p class="method">Each row marks a smaller deficit to the class leader. Times are Daytona time (ET). Select a time to jump to that crossing. These calls use timing, pit visits and flags.${events.some((e) => e.kind === 'wave') ? ' Race control does not list individual wave-around recipients.' : ''}</p>
  </details>`;
}

// Tell the notable stories individually. Group routine returns so that a long
// interval stays readable. The expandable list preserves every event.
function recoveryStory(j, start, add) {
  const first = j.losses[0];
  const grouped = { pit: [], unclear: [] };
  for (const e of j.recoveries) {
    const initial = e.at === first.back;
    if (!initial && grouped[e.kind]) {
      grouped[e.kind].push(e);
      continue;
    }
    const at = timeLink(e.at);
    const result = e.down
      ? `cut the deficit to ${downText(e.down)}`
      : 'put #' + num + ' <b>back on the lead lap</b>';
    const duration = initial
      ? `, ${intervalTime(e.at - first.at)} ${first.at === start ? 'into the recap' : 'after losing it'}`
      : '';
    if (e.kind === 'track') {
      const previous = e.previousPass?.at > start ? `cleared #${e.previousPass.car}, then ` : '';
      const sector = e.sector ? ` in sector ${e.sector}` : '';
      add(
        e.at,
        `${esc(e.driver)} ${previous}got ahead of class leader #${e.leader}${sector}${previous ? ' a lap later' : ''} under green. That ${result} at ${at}${duration}.`,
      );
    } else if (e.kind === 'wave') {
      add(e.at, `A likely <b>wave-around</b> under yellow ${result} at ${at}${duration}.`);
    } else {
      const how = e.kind === 'pit' ? ` as class leader #${e.leader} cycled through the pits` : '';
      const why = e.kind === 'unclear' ? ' The cause is unclear.' : '';
      add(e.at, `At ${at}, #${num} was <b>back on the lead lap</b>${how}${duration}.${why}`);
    }
  }
  for (const [kind, group] of Object.entries(grouped)) {
    if (!group.length) continue;
    const last = group.at(-1);
    if (group.length === 1) {
      const result = last.down
        ? `cut its deficit to ${downText(last.down)}`
        : 'returned to the lead lap';
      const context =
        kind === 'pit' ? ` as class leader #${last.leader} pitted` : '. The cause is unclear';
      add(last.at, `At ${timeLink(last.at)}, #${num} ${result}${context}.`);
      continue;
    }
    const returns = group.every((e) => !e.down);
    const number = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five'][group.length] ?? group.length;
    const more = first.back && first.back < group[0].at ? ' more' : '';
    const subject = returns ? 'returns to the lead lap' : 'lap gains';
    const cause =
      kind === 'pit'
        ? 'as the leaders cycled through the pits'
        : 'without a clear cause in the timing data';
    add(last.at, `${number}${more} ${subject} came ${cause}.`);
  }
}
function report(c, snap, leader) {
  const { start, t: end, prev, now, quick, yellow, journey: j } = snap;
  if (start === end) return '<p>Move the replay forward to build a recap.</p>';
  if (prev.state === 'Retired' || prev.state === 'Finished')
    return `<p>#${num} had already ${prev.state === 'Retired' ? 'retired' : 'finished'} when this window began. It recorded no further laps.</p>`;
  const observed = race.lastEvidence(c, end);
  if (observed !== null && observed <= start)
    return '<p>No further crossings or pit activity were recorded for this car.</p>';
  const { best, worst, positions, spans, peak, losses } = j;
  const excursion = positions.length > 1;
  const rank = (p) => '<b>P' + p + '</b>';
  const pulse = (pt) => (pt.until - pt.at < 60000 && pt.until < j.activeEnd ? 'briefly ' : '');
  const highlight = [
    ...(worst.pos > Math.max(prev.pos, now.pos) ? [worst] : []),
    ...(best.pos < Math.min(prev.pos, now.pos) ? [best] : []),
  ].sort((a, b) => a.at - b.at);
  const driverAt = (at) => esc(race.sample(c, at).driver);
  const last = positions.at(-1);
  const first = losses[0],
    final = losses.at(-1);
  const moments = [];
  const add = (at, line) => moments.push({ at, line });
  const opened =
    prev.pos === now.pos && excursion
      ? `${esc(prev.driver)} had #${num} in ${rank(prev.pos)} when you left. It was back in ${rank(now.pos)} when you returned.`
      : `${esc(prev.driver)} started this stretch in ${rank(prev.pos)}.`;
  // Only draw on explicit messages for this car. Do not attribute a change
  // in rank to a spin, a penalty, a stop or a restart by proximity alone.
  const alerts = snap.events.filter((e) => e.kind === 'rc').reverse();
  const spin = alerts.find((e) => /^CAR \d+ SPUN AT TURN \d+/i.test(e.message));
  const wall = alerts.find((e) => /^CAR \d+ BEHIND THE WALL/i.test(e.message));
  const penalty =
    alerts.find((e) => /penalty .*stop\s*\+\s*\d+/i.test(e.message)) ||
    alerts.find((e) => /penalty .*drive through/i.test(e.message));
  if (wall) add(wall.at, `Race control reported #${num} behind the wall at ${timeLink(wall.at)}.`);
  else if (spin)
    add(
      spin.at,
      `Race control reported a spin at Turn ${spin.message.match(/turn (\d+)/i)[1]} at ${timeLink(spin.at)}.`,
    );
  if (penalty) {
    const stop = penalty.message.match(/stop\s*\+\s*(\d+)/i);
    const reason = /stint energy/i.test(penalty.message)
      ? ' for a stint energy violation'
      : /pit lane speed/i.test(penalty.message)
        ? ' for speeding in the pits'
        : '';
    add(
      penalty.at,
      `At ${timeLink(penalty.at)}, race control issued a ${stop ? stop[1] + '-second stop-and-hold' : 'drive-through'} penalty${reason}.`,
    );
  }
  for (const h of highlight) {
    const sample = race.sample(c, h.at);
    const inPits = sample.state === 'In pits';
    const subject = inPits ? '#' + num : esc(sample.driver);
    const pit = inPits ? ' while in pit lane' : '';
    if (h.pos === 1) {
      add(
        h.at,
        `${subject} took the ${esc(label(c.cls))} lead${pit} at ${timeLink(h.at)} and held it for ${intervalTime(h.until - h.at)}.`,
      );
    } else {
      const verb = h === worst ? 'fell to' : 'climbed to';
      add(
        h.at,
        `${sample.driver === prev.driver ? '#' + num : subject} ${pulse(h)}${verb} ${rank(h.pos)}${pit} at ${timeLink(h.at)}.`,
      );
    }
  }
  if (losses.length) {
    const low = spans.at(-1).down;
    if (!spans[0].down)
      add(
        first.at,
        `At ${timeLink(first.at)}, #${num} went <b>${downText(spans.find((p) => p.down > 0).down)} down</b> to the class leader.`,
      );
    else add(start, `The car was already ${downText(spans[0].down)} down to the class leader.`);
    if (peak.down > (spans[0].down || 1))
      add(peak.at, `The deficit reached <b>${downText(peak.down)}</b> at ${timeLink(peak.at)}.`);
    recoveryStory(j, start, add);
    if (losses.length > 1 && final.back === null)
      add(final.at, `#${num} fell off the lead lap again at ${timeLink(final.at)}.`);
    if (low > 0 && now.state !== 'Retired' && observed === null) {
      const recovered = peak.down - low;
      add(
        end,
        recovered
          ? `It made up ${downText(recovered)} from its largest deficit and ended this stretch ${downText(low)} down.`
          : `It ended this stretch ${downText(low)} down.`,
      );
    }
  }
  if (now.state === 'Retired')
    add(c.out, `Race control confirmed the retirement of #${num} at ${timeLink(c.out)}.`);
  else if (excursion) {
    const back = positions.slice(0, -1).some((p) => p.pos === last.pos);
    const up = last.pos < positions.at(-2).pos;
    const verb = back ? (up ? 'recovered to' : 'returned to') : up ? 'moved up to' : 'fell to';
    const actor = race.sample(c, last.at).state === 'In pits' ? '#' + num : driverAt(last.at);
    // Include a later setback if the car had already led earlier in the interval.
    const since = Math.max(highlight.at(-1)?.until ?? start, final?.back ?? start);
    const lateDrop = positions
      .filter(
        (p) => p.at >= since && p.at < last.at && p.pos > last.pos + 2 && p.until - p.at >= 120000,
      )
      .sort((a, b) => b.pos - a.pos)[0];
    if (up && lateDrop && highlight.includes(best))
      add(lateDrop.at, `By ${timeLink(lateDrop.at)}, the car was down to ${rank(lateDrop.pos)}.`);
    add(last.at, `${actor} ${verb} ${rank(last.pos)} at ${timeLink(last.at)}.`);
  } else if (!losses.length) add(end, `#${num} held that position throughout.`);
  // Keep long intervals readable without listing every change in a pit cycle.
  const sentences = [opened, ...moments.sort((a, b) => a.at - b.at).map((m) => m.line)];
  const lines = [];
  while (sentences.length)
    lines.push(sentences.splice(0, sentences.length === 4 ? 2 : 3).join(' '));
  const context = [];
  if (yellow >= 60000 && yellow / (end - start) > 0.25)
    context.push(`The field spent ${intervalTime(yellow)} under full course yellow.`);
  if (now.state !== 'Retired' && observed === null && now.n) {
    const gap = race.gap(now, leader);
    if (now.pos === 1)
      context.push(`#${num} ${now.state === 'Finished' ? 'won' : 'leads'} ${esc(label(c.cls))}.`);
    else if (gap?.ms >= 0)
      context.push(
        `${now.official ? 'In the official results' : 'At the last shared crossing'}, #${num} was <b>${seconds(gap.ms)} s</b> behind class leader #${leader.c.n}.`,
      );
  }
  if (now.n - prev.n === 1) context.push(`The only lap took <b>${lap(quick)}</b>.`);
  else if (quick) context.push(`The fastest of ${now.n - prev.n} laps was <b>${lap(quick)}</b>.`);
  return (
    lines.map((line) => '<p>' + line + '</p>').join('') +
    '<p class="detail">' +
    context.join(' ') +
    '</p>'
  );
}
function journeyChart(c, snap) {
  const { journey: j, start, t: end } = snap;
  if (end === start || j.activeEnd <= start || snap.prev.state === 'Finished') return '';
  const xy = (at) => (((at - start) / (end - start)) * 100).toFixed(4);
  const size = race.cars.filter((x) => x.cls === c.cls).length;
  const y = (p) => 5 + ((p - 1) / Math.max(1, size - 1)) * 54;
  const path =
    j.points.map((p, i) => (i ? 'H' + xy(p.at) + 'V' + y(p.pos) : 'M0 ' + y(p.pos))).join(' ') +
    'H100';
  const legend = j.losses.length
    ? '<i></i> Off lead lap · ' + intervalTime(j.timeDown)
    : 'Lead lap throughout';
  const desc =
    'Class position from P' +
    snap.prev.pos +
    ' to P' +
    snap.now.pos +
    ', best P' +
    j.best.pos +
    ', worst P' +
    j.worst.pos +
    '.';
  return `<div class="pathCard">
    <div class="row"><span class="eyebrow">Class position</span><span class="right">${legend}</span></div>
    <div class="spark"><span>P1</span><span>P${size}</span>
      <svg viewBox="0 0 100 64" preserveAspectRatio="none" role="img" aria-label="${desc}">
        <path d="M0 5H100 M0 32H100 M0 59H100" stroke="#333a44" stroke-width="1" vector-effect="non-scaling-stroke"/>
        ${j.losses.map((e) => `<rect x="${xy(e.at)}" width="${Math.max(0.3, Number(xy(e.until)) - Number(xy(e.at)))}" y="0" height="64" fill="#fa687b" opacity=".28"/>`).join('')}
        <path d="${path}" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" fill="none"/>
      </svg>
    </div>
    <div class="row axis"><span>${stamp(start, true)}</span><span class="right">${stamp(end, true)}</span></div>
  </div>`;
}
function catchUp() {
  const c = car();
  const [start, end] = recapRange();
  const snap = race.summary(c, start, end);
  const { now, prev, drivers, yellow, events, stops } = snap;
  const atEnd = race.board(end);
  const summary = race.practice ? '' : report(c, snap, atEnd.classes[c.cls][0]);
  const presets = [
    [900000, '15m'],
    [3600000, '1h'],
    [10800000, '3h'],
    [21600000, '6h'],
    [1e9, 'Start'],
  ];
  if (mark != null && mark < t) presets.push([-1, 'Mark']);
  presets.push([-2, 'Custom']);
  const box = (title, val) =>
    `<div><span class="eyebrow">${title}</span><strong>${val}</strong></div>`;
  const rival = atEnd.ids.get(other),
    duel = !race.practice && rival && race.duel(now, rival, start);
  const trend = duel
    ? '<div class="duel"><div class="eyebrow">#' +
      num +
      ' vs #' +
      other +
      ' · Last ' +
      duel.laps +
      ' green laps</div><strong class="accent">' +
      seconds(duel.gain) +
      ' s ' +
      (duel.gain >= 0 ? 'gained' : 'lost') +
      '</strong><p>At the line, the gap went from ' +
      signed(duel.from) +
      ' s on lap ' +
      duel.start +
      ' to ' +
      signed(duel.to) +
      ' s on lap ' +
      duel.end +
      '.</p></div>'
    : '';
  const practice = `
    <div class="boxes">${box('Laps', now.n - prev.n)}${box('Quickest', lap(snap.quick))}${box('Car best', lap(now.bestMs))}</div>
    <h3>Drivers on the timing cards</h3><p>${drivers.map(esc).join(' → ') || 'No completed laps in this interval.'}</p>
    <p>Practice order uses the fastest recorded laps until the official classification arrives. Driver names are observed at lap completion. Pit crossings alone cannot confirm a handover time.</p>`;
  const result = now.state === 'DNS' ? '<p>Did not start.</p>' :
    now.state === 'Not running' ? '<p>Not running at the finish. The archive gives no retirement time.</p>' :
    end >= race.officialAt && c.adjustment ? `<p>Official elapsed time includes an adjustment of +${seconds(c.adjustment)} s.</p>` : '';
  dialog(
    'Catch up · #' + num + ' ' + c.team,
    `<div class="seg row">${presets.map(([v, n]) => `<button data-range="${v}" aria-pressed="${summaryRange === v}">${n}</button>`).join('')}</div>
    ${summaryRange === -2 ? rangeEditor(start, end) : ''}
    <div id="recap">
    <div id="dates">${day(start)} → ${day(end)}</div>
    ${returnPanel(c, snap)}
    ${result}
    ${race.practice ? practice : now.state === 'DNS' ? '' : `
    <div class="boxes">${box('Class pos.', 'P' + prev.pos + ' → P' + now.pos)}${box('Pit entries', stops)}${box('Under FCY', short(yellow))}</div>
    ${journeyChart(c, snap)}
    ${recoveryPanel(snap.journey.recoveries)}
    <div id="narrative">${summary}</div>${trend}
    <h3>Driver rotation</h3><p>${drivers.map(esc).join(' → ')}</p>`}
    <div class="row"><h3>Key moments</h3><button class="right text" id="mark">Mark this time</button></div>
    <div>${stories(events)}</div></div>`,
  );
  if (summaryRange === -2) {
    bindWindowEditor(start, end);
    if (end !== t) $('mark').textContent = 'Mark end time';
  }
  $('mark').onclick = () => {
    mark = end;
    saveSession();
    $('mark').textContent = 'Marked ' + clock(end);
  };
}
function jumps() {
  const c = car();
  const jumpButton = (v, n) => `<button data-t="${v}">${n}</button>`;
  const duration = info.durationMs ?? archive.end;
  const options = [
    [0, 'Start'],
    [Math.floor(duration / 4), 'Quarter'],
    [Math.floor(duration / 2), 'Halfway'],
    [Math.floor(duration * 3 / 4), 'Three quarters'],
    [duration - 3600000, 'Last hour'],
    [duration - 600000, 'Last 10 min'],
    [race.checkered, 'Checkered flag'],
    [race.officialAt, 'Final results'],
  ].filter(([at]) => at >= 0 && at <= ceiling());
  if (broadcast && !done()) options.push([ceiling(), 'Broadcast now']);
  const pick = (cond) => c.pits.filter(cond);
  const prev = pick((p) => p[0] < t).at(-1),
    next = pick((p) => p[0] > t)[0];
  const swap = pick((p) => Number.isFinite(p[1]) && p[1] > t && p[2] !== p[3])[0];
  const yellow = race.yellows.find((p) => p[1] > t);
  const links = [
    [prev?.[0], 'Previous pit in'],
    [next?.[0], 'Next pit in'],
    [swap?.[1], 'Next handover'],
    [yellow?.[1], 'Next restart'],
  ].filter(([at]) => at != null && at <= ceiling());
  dialog(
    'Jump to race time',
    `<h3>Elapsed time · HH:MM:SS</h3><form class="row" id="go"><input aria-label="Elapsed time" id="dest" type="text" value="${clock(t)}" pattern="[0-9]{1,2}:[0-5][0-9]:[0-5][0-9]" required><button class="primary">Go</button></form>
    <h3>Race milestones</h3><div class="choices">${options.map((x) => jumpButton(...x)).join('')}</div>
    ${links.length ? `<h3>#${num} · ${esc(c.team)}</h3><div class="choices">${links.map((x) => jumpButton(...x)).join('')}</div>` : ''}
    <h3>Full course yellows</h3>
    ${race.yellows.map(([a, b]) => {
      const detail = Number.isFinite(b) ? 'Restart at ' + clock(b) + ' · ' + short(b - a) + ' under yellow' :
        'In progress · ' + short(t - a) + ' under yellow';
      return `<button class="story" data-t="${a}"><time>${clock(a)}</time>${icon('flag')}<span>${detail}</span></button>`;
    }).join('') || '<p>No cautions yet.</p>'}`,
  );
  $('go').onsubmit = (e) => {
    e.preventDefault();
    const target =
      $('dest')
        .value.split(':')
        .reduce((n, v) => 60 * n + Number(v), 0) * 1000;
    if (target > ceiling()) {
      $('dest').setCustomValidity((broadcast ? 'Broadcast through ' : 'Last crossing at ') + clock(ceiling()));
      $('dest').reportValidity();
      return;
    }
    $('dialog').close();
    seek(target);
  };
  $('dest').oninput = () => $('dest').setCustomValidity('');
}
function pits() {
  const c = car();
  dialog(
    'Pit history · #' + num,
    `<p>Elapsed pit entry and time spent in the lane, including transit. Select an entry to replay it.</p>` +
      c.pits
        .slice(0, selected.seen)
        .map(
          ([a, b, p, q], i) =>
            `<button class="story" data-t="${a}"><time>${clock(a)}</time><b>${i + 1}</b><span>${esc(c.drivers[p])}${p !== q && b <= t ? ' → ' + esc(c.drivers[q]) : ''} · <b>${b <= t ? lap(b - a) : t >= race.officialAt ? 'No exit recorded' : 'In pits'}</b></span></button>`,
        )
        .reverse()
        .join('') +
      (!selected.seen ? '<p>No visits yet.</p>' : ''),
  );
}

function timingSource() {
  if (isDemo) return `<h3>Daytona 24 · Fictional race</h3>
  <p>Your browser simulates a 24-hour race with ${archive.cars.length} cars. All teams, drivers and timing are fictional. Some entries share placeholder names and car models.</p>
  <p>Start with <b>Catch up</b> to see how #75 got back on the lead lap. Select an orange timestamp to revisit the action, or switch to <b>Replay</b> to explore all 24 hours.</p>
  <p><a target="_blank" rel="noreferrer" href="https://github.com/Palmer-LOL/STINT">STINT on GitHub</a></p>`;
  const source = info.source.startsWith('https://imsa.results.alkamelcloud.com/') ? info.source : 'https://imsa.results.alkamelcloud.com/';
  const notes = race.practice
    ? 'WeatherTech test sessions use best laps. Positions are provisional until the official results arrive. Flag times come from the replay clock at one-second resolution. The timing cards identify a driver on each lap. They do not establish the exact time of a change.'
    : archive.rc.length ? 'Results, grid, timing cards, race control, pit stops and weather are included.'
    : 'The archive includes the flag report without individual race control messages. Not running is a final status. It does not establish the time of retirement. A pit entry can remain open without a recorded exit.';
  return `<h3>${esc(info.title)} · ${esc(info.date)}</h3>
  <p>${esc(info.series)} · <a target="_blank" rel="noreferrer" href="${esc(source)}">IMSA / Al Kamel archive</a></p>
  <p>${notes} The simulator works offline. The car illustrations are stylized.</p>`;
}
function about() {
  dialog(
    isDemo ? 'About the demo' : 'About this replay',
    `${timingSource()}
  <h3>Broadcast mode</h3>
  <p>Adjust Delay to match your video. Pause freezes ordinary playback. Seek back to review earlier laps, then choose Back to broadcast. Driver alerts can follow one driver or every confirmed change on a car.</p>
  <p>Use Simulator → Try 8 hours to rehearse an overnight break. ${isDemo ? '' : 'With saving enabled, Step away keeps the simulated feed on the device clock even if you close the file. Reopen it in the same browser to catch up. '}Your dashboard stays at the saved time until you choose Catch up.</p>
  <p>${isDemo ? 'Changes last until you reload the page. Choose Reset demo in Simulator settings to return to the starting view.' :
    'Broadcast stores your place, selected car, speed, delay, driver selection and marked time locally when storage is available. You can turn saving off. Replay opens the unrestricted archive with its own temporary mark.'}</p>
  <h3>Watching the race</h3>
  <p>Choose a car in Standings. The search includes co-drivers. Select ${race.practice ? 'Best' : 'Gap'} to cycle between ${race.practice ? 'best lap' : 'leader gap'}, interval and last lap. Use space to play and the arrows to move one minute. Tap the clock for precise jumps. The slider covers the available race time.</p>
  <p>Open Catch up for a recap of the selected car. Custom accepts Daytona time (ET) and elapsed race time. Use 24-hour HH:MM or HH:MM:SS. The end follows the replay clock unless you edit it. Choose Apply to refresh. Click an orange timestamp in the story to jump there. Mark a time there, move forward and choose Mark to recap just that period. Playback pauses when the page is hidden.</p>
  ${race.practice ? '' : `<h3>How the timing works</h3>
  <p>The recap follows every timing-line change, including short shifts during stops. The orange trace shows class position and the red shading marks time off the class lead lap. One extra crossing by a leader is insufficient on its own to classify a car a lap down.</p>
  <h3>Lap recoveries</h3>
  <p>Open Timing evidence in Catch up to see each lap gained, including partial recoveries. Pit cycles match a class leader’s pit visit to the change in order. A likely wave-around requires an active race control call under yellow and a car that stayed out. The public log does not name recipients.</p>
  <p>On track means the two cars crossed in reverse order on consecutive trips past the line under green, with no pit visits and a swing of five seconds or less. Sector splits can narrow down where it happened. Timing alone cannot show whether traffic or a driver yielding played a role. Unclear means the evidence is incomplete or mixed.</p>
  <p>The grid sets the initial order. Each finish-line crossing updates the standings. Gaps compare the last common completed lap, with full laps shown separately. Positions between crossings are approximate. A dash means a gap is pending, for example after a lead change. Race control penalties can affect the official results, shown after the last finisher. Lap times include recorded laps later invalidated for awards.</p>
  <p>Lap analysis compares matching lap numbers, even when completed at different times. Lap dots include pit laps and cautions. A point on the pace chart jumps to the selected car’s crossing. A gap point jumps to the later crossing. The gap chart subtracts the rival’s crossing time from the selected car’s. Sector times come from completed laps only.</p>
  <p>Driver stints start at the green or a handover at pit exit. The departing driver’s time ends at pit entry. A stop with the same driver stays inside the stint. When a car has no recorded finish or retirement, the final estimate ends at the last available crossing or pit record. Typical green run is the median of up to five prior runs longer than 30 minutes without a full course yellow, with a minimum of two samples. It is not a fuel reading.</p>
  <p>Pit history includes passes through the lane. Race log includes flags and messages explicitly naming the selected car. Some multi-car or indirect references can be missed. Select Race control for the full log. Weather shows the latest recorded sample.</p>`}`,
  );
}
function connect() {
  connectCompanion();
  $('cursor').oninput = (e) => {
    pause();
    if (!broadcast) seek(+e.target.value);
    else {
      const at = +e.target.value;
      $('hint').hidden = false;
      $('hint').textContent = clock(at);
      $('hint').style.left = clamp(at / (ceiling() || 1) * e.target.clientWidth, 42, e.target.clientWidth - 42) + 'px';
      $('knob').style.left = 100 * at / (ceiling() || 1) + '%';
    }
  };
  $('cursor').onchange = (e) => {
    if (broadcast) {
      $('hint').hidden = true;
      seek(+e.target.value);
    }
  };
  $('cursor').onpointermove = (e) => {
    const rect = e.target.getBoundingClientRect(),
      ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    $('hint').hidden = false;
    $('hint').textContent = clock(ratio * ceiling());
    $('hint').style.left = clamp(ratio * rect.width, 42, rect.width - 42) + 'px';
  };
  $('cursor').onpointerleave = $('cursor').onpointerup = () => ($('hint').hidden = true);
  $('toggle').onclick = toggle;
  $('prev').onclick = () => seek(t - 60000);
  $('next').onclick = () => seek(t + 60000);
  $('rate').onchange = (e) => {
    speed = +e.target.value;
    lastFrame = performance.now();
    saveSession();
  };
  $('scope').onchange = invalidate;
  $('order').onclick = () => {
    col = (col + 1) % 3;
    renderRank();
  };
  $('query').oninput = () => {
    renderRank();
    $('rank').scrollTop = 0;
  };
  $('find').onclick = () => {
    $('searchBox').hidden = !$('searchBox').hidden;
    $('query').value = '';
    renderRank();
    if (!$('searchBox').hidden) $('query').focus();
  };
  $('length').onchange = invalidate;
  $('other').onchange = (e) => {
    other = e.target.value;
    invalidate();
  };
  $('close').onclick = () => $('dialog').close();
  $('dialog').onclick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (
      e.target === $('dialog') &&
      !$('close').disabled &&
      (e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom)
    )
      $('dialog').close();
  };
  $('catch').onclick = () => {
    if (summaryRange === -1 && (mark == null || mark >= t)) summaryRange = 3600000;
    if (summaryRange === -2 && (customStart >= t || customEnd > t)) summaryRange = 3600000;
    catchUp();
  };
  $('stints').onclick = pits;
  $('jump').onclick = $('clock').onclick = jumps;
  $('sources').onclick = $('about').onclick = about;
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    const d = el.dataset;
    if (d.t !== undefined) {
      pause();
      $('dialog').close();
      seek(+d.t);
      if (innerWidth <= 740) window.scrollTo(0, 0);
    }
    if (d.range) {
      if (+d.range === -2 && (customStart == null || customStart >= t || customEnd > t)) {
        customStart = recapRange()[0];
        customEnd = null;
      }
      summaryRange = +d.range;
      catchUp();
    }
    if (d.car) choose(d.car, true);
    if (d.group) {
      group = d.group;
      choose(group === 'All' || car().cls === group ? num : rankList()[0].c.n);
      const item = $('rank').querySelector('[aria-pressed=true]');
      $('rank').scrollTop = 0;
      if (item) {
        const list = $('rank');
        const dx = item.getBoundingClientRect().top - list.getBoundingClientRect().top;
        if (dx + item.offsetHeight > list.clientHeight) list.scrollTop = dx - list.clientHeight / 2;
      }
    }
    if (d.mode) {
      mode = d.mode;
      document
        .querySelectorAll('[data-mode]')
        .forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
      invalidate();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (
      $('dialog').open ||
      ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey
    )
      return;
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      toggle();
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      seek(t + (e.key === 'ArrowLeft' ? -60000 : 60000));
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
}
function failed(e) {
  $('app').hidden = true;
  $('loading').hidden = false;
  $('loading').textContent = 'Unable to load session. ' + e.message;
  console.error(e);
}
async function readSnapshot(element) {
  const bytes = Uint8Array.from(atob(element.textContent.trim()), (ch) => ch.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}
async function boot() {
  const select = $('sessionSelect');
  const demo = isDemo ? demoRace() : null;
  const snapshots = [...document.querySelectorAll('script.snapshot')];
  const entries = demo ? [demo.info] : snapshots.map((el) => JSON.parse(el.dataset.info));
  const [requested, id] = location.hash.slice(1).split('/');
  entries.forEach((entry) => select.add(new Option(entry.date.slice(0, 4) + ' · ' + entry.title, entry.id)));
  $('sessionPicker').hidden = entries.length === 1;
  async function loadSession(index, on) {
    if (archive) pause();
    select.disabled = true;
    setArchive(demo ?? await readSnapshot(snapshots[index]), entries[index]);
    mode = 'pace';
    col = 0;
    timeBasis = 'local';
    for (const btn of document.querySelectorAll('[data-mode]'))
      btn.setAttribute('aria-pressed', btn.dataset.mode === mode);
    $('scope').value = 'focus';
    select.selectedIndex = index;
    const year = info.date.slice(0, 4);
    document.title = 'STINT · ' + info.title + (isDemo ? '' : ' / ' + year);
    $('eventName').textContent = info.title;
    $('season').textContent = isDemo ? 'Fictional race' : year;
    const date = localDate(0).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const last = Math.floor((archive.localStart + archive.end) / DAY);
    const dates = date + (last ? '–' + localDate(last).getUTCDate() : '') + ', ' + year;
    $('venue').textContent = isDemo ? `Fictional race · ${archive.cars.length} cars · 24 hours` : 'Daytona International Speedway · ' + dates;
    if (isDemo) $('sources').textContent = 'About the demo';
    $('sessionDetail').textContent = date + ' · ' + (archive.practice ? 'Practice · Best lap' : 'Race') +
      ' · ' + archive.cars.length + ' entries';
    $('app').hidden = false;
    $('loading').hidden = true;
    useMode(on, true);
    select.disabled = false;
  }
  connect();
  select.onchange = () => loadSession(select.selectedIndex, Boolean(broadcast))
    .then(() => updateFragment(Boolean(broadcast))).catch(failed);
  const index = !isDemo && !requested && entries.length > 1 ? lastAwaySession(entries) :
    Math.max(0, entries.findIndex((e) => e.id === id));
  await loadSession(index,
    requested === 'broadcast' || (requested !== 'replay' && document.documentElement.dataset.start === 'broadcast'));
  if (isDemo && ['catch-up', 'overnight'].includes(requested)) {
    if (requested === 'overnight') rehearseOvernight();
    else catchUp();
    $('dialog').addEventListener('close', () => {
      try { history.replaceState(null, '', location.href.split('#')[0]); } catch { location.hash = ''; }
    }, { once: true });
  }
  document.fonts.ready.then(draw);
  requestAnimationFrame(tick);
}
boot().catch(failed);
