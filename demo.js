'use strict';

// The fictional 24-hour race used for the README screenshots. All timing
// comes from the same seeded sequence, including sector splits and pit visits.
// Keep the field order stable so every run reconstructs the same race.
function demoRace() {
  const minute = 60000, hour = 60 * minute;
  const entries = [
    ['16', 'Meridian Racing', 'Theo Grant'],
    ['75', 'Northstar Racing', 'Maya Hart'],
    ['92', 'Pacific Motorsport', 'Leo Vega'],
    ['44', 'Crest Autosport', 'Kira Ellis'],
    ['07', 'Strata Racing', 'Alex Navarro'],
    ['51', 'Driftwood Sport', 'Noah Hahn'],
    ['31', 'Vertex Autosport', 'Eli Morgan'],
    ['88', 'Arrowhead Racing', 'Nora Davis'],
    ['24', 'Summit GT', 'Kai Jensen'],
    ['60', 'Blackpine Racing', 'Marco Cruz'],
    ['8', 'Harbor Motorsport', 'Julian Ray'],
    ['33', 'Granite Racing', 'Max Keller'],
    ['95', 'Vantage GT', 'Sara Lin'],
    ['56', 'Vector Racing', 'Owen Diaz'],
    ['41', 'Sierra GT', 'Ben Fischer'],
  ];
  const models = [
    'Porsche 911 GT3 R', 'Mercedes-AMG GT3', 'BMW M4 GT3',
    'Ford Mustang GT3', 'Corvette Z06 GT3.R', 'Aston Martin Vantage GT3',
  ];
  let seed = 2378;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const noise = () => Math.round((random() - 0.5) * 790);

  // Use a common reference clock, then add class pace, traffic and pit losses.
  const cautions = [
    [45, 48], [90, 96], [131, 133], [189, 194], [243, 245],
    [300, 305], [420, 425], [520, 525], [571, 574],
  ];
  const base = [0];
  for (let i = 1; i < 875; i++) {
    const yellow = cautions.some(([a, b]) => a <= i && i <= b);
    base[i] = base[i - 1] + (yellow ? 207000 : 108350) +
      Math.round(450 * Math.sin(i * 0.5) + 500 * (random() - 0.5));
  }
  const clock = (lap) => base[lap] + Math.floor(lap / 32) * 75200;
  const flags = [[0, 'GF']];
  for (const [start, end] of cautions)
    flags.push([clock(start - 1) + 42000, 'FCY'], [clock(end) + 22000, 'GF']);
  flags.push([24 * hour, 'FF']);

  // Interpolate accumulated gaps in seconds between key laps. The two
  // contenders have distinct timing variations on the last 20 visible laps.
  function gapAt(lap, points) {
    const index = points.findIndex(([i]) => i >= lap);
    if (index < 0) return points.at(-1)[1];
    const [u, a] = points[index - 1], [v, b] = points[index];
    return a + (b - a) * (lap - u) / (v - u);
  }
  const northstar = [
    [0, 1.1], [85, 6], [120, 18], [220, 14], [253, 6], [263, 5], [282, 32],
    [290, 19], [304, 4.7], [314, 7.9], [319, 9.8], [335, 7.1], [345, 2.617], [660, 65],
  ];
  const variation = {
    '16': [0, 145, 233, 496, 843, 374, -130, 654, 489, 32, -220, 350, 780, 129, 154, -200, 260, 543, 47, 140, 0],
    '75': [0, -127, 322, 236, -112, 718, 326, 119, -201, 46, -411, 81, -406, 154, -196, 186, 82, -269, 150, 117, 0],
  };
  const gaps = [0, 3, 8.253, 13.924, 15.369, 22.712, 28.813, 36.711, 42.091,
    53.902, 75.426, 96.758, 138.71, 202.754, 335.719];
  const rotation = [0, 1, 1, 2, 3, 0, 1, 2, 2, 0, 3, 3, 1, 2, 3, 0, 1, 2, 3,
    0, 1, 2, 3, 0, 1, 2, 3, 0, 1];
  const cars = [];
  function add(cls, n, team, driver, index) {
    const focus = n === '75', pro = cls === 'GTDPRO';
    const drivers = focus ? ['Luca Reed', 'Ella Kim', 'Sam Blake', driver]
      : ['A. Taylor', 'S. Silva', 'T. Ward', driver];
    const car = {
      n, cls, grid: cars.length + 1, team, model: models[index % models.length],
      drivers, roster: [...drivers].sort(), laps: [], pits: [], out: null,
    };
    const stops = Array.from({ length: 28 }, (_, k) =>
      (k + 1) * (cls === 'GTP' ? 30 : 32) + (pro && index > 1 ? index % 7 - 2 : 0));
    // Stagger stops around #75's setback and return to the lead lap.
    if (pro) {
      stops[8] = n === '16' ? 290 : focus ? 282 : 282 + (index * 3) % 10;
      stops[9] = n === '16' ? 313 : focus ? 317 : 313 + (index * 5) % 10;
    }
    const target = gaps[index] ?? 0;
    const points = focus ? northstar : [
      [0, 1.3 * index], [220, index * 9], [258, index * 6], [281, index * 7],
      [291, index * 4], [304, index * 3.4], [317, index * 4], [345, target], [670, target * 2.43],
    ];
    const pace = { GTP: 96000, LMP2: 99800, GTD: 110450, GTDPRO: 108350 }[cls];
    let time = 0, pitLoss = 0, traffic = 0;
    for (let i = 1; i < base.length && time < 24 * hour; i++) {
      const stop = car.pits.length, inPit = stops[stop] === i, who = rotation[stop];
      const gap = pro ? gapAt(i, points) : index * 4 + index * i * 0.068;
      traffic = Math.round(0.7 * traffic + noise());
      const delta = variation[n]?.[i - 325] ?? traffic;
      const next = base[i] + i * (pace - 108350) + Math.round(gap * 1000) + delta + pitLoss;
      const lap = next - time;
      const s1 = Math.round(lap * 0.347 + noise() * 0.45);
      const s2 = Math.round(lap * 0.367 + noise() * 0.35);
      car.laps.push([next, lap, who, s1, s2, lap - s1 - s2, inPit ? 1 : 0]);
      time = next;
      if (inPit) {
        const loss = 75200 + (focus && stop === 8 ? 7900 : focus && stop === 9 ? -7900 : 0);
        const start = next - 8150 - Math.floor(random() * 2600);
        car.pits.push([start, start + loss + 17500 + Math.floor(random() * 3400), who, rotation[stop + 1]]);
        pitLoss += loss;
      }
    }
    car.best = Math.min(...car.laps.map((lap) => lap[1]));
    cars.push(car);
  }

  function group(cls, count, first) {
    for (let i = 0; i < count; i++) add(cls, String(first + i), 'Team ' + (first + i), 'A. King', i);
  }
  group('GTP', 10, 101);
  group('LMP2', 11, 201);
  entries.forEach((entry, index) => add('GTDPRO', ...entry, index));
  group('GTD', 20, 301);

  const finish = (car) => car.laps.at(-1)[0];
  [...cars].sort((a, b) => b.laps.length - a.laps.length || finish(a) - finish(b))
    .forEach((car, i) => { car.finish = i + 1; });
  const previewMs = Math.ceil((clock(345) + 25000) / minute) * minute;
  return {
    version: 1, localStart: 13 * hour + 40 * minute,
    info: {
      id: 'daytona-demo', title: 'Daytona 24 · Demo', date: '2026-01-24', kind: 'race',
      focus: '75', durationMs: 24 * hour, feedMs: previewMs + 30000, previewMs,
    },
    end: Math.max(...cars.map(finish)), flags, cars, rc: [], weather: [[0, 72, 84], [9 * hour, 63, 68]],
  };
}
if (typeof module !== 'undefined') module.exports = { demoRace };
