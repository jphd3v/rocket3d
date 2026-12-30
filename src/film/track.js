import { clamp01 } from '../math.js';

// A smooth way through rows of [time, a, b, c...]. Returns a function that
// writes the values at a time into an array. Before the first row and after the
// last one the values stand still.
export function createTrack(rows) {
  const size = rows[0].length - 1;

  function slope(i, c) {
    const before = rows[Math.max(0, i - 1)];
    const after = rows[Math.min(rows.length - 1, i + 1)];
    return (after[c] - before[c]) / (after[0] - before[0]);
  }

  return function (time, out) {
    let i = 0;
    while (i < rows.length - 2 && time > rows[i + 1][0]) i++;
    const a = rows[i];
    const b = rows[i + 1];
    const span = b[0] - a[0];
    const t = clamp01((time - a[0]) / span);
    const t2 = t * t;
    const t3 = t2 * t;
    for (let c = 1; c <= size; c++) {
      out[c - 1] =
        a[c] * (2 * t3 - 3 * t2 + 1) +
        slope(i, c) * span * (t3 - 2 * t2 + t) +
        b[c] * (3 * t2 - 2 * t3) +
        slope(i + 1, c) * span * (t3 - t2);
    }
    return out;
  };
}

// The same with straight lines between the rows.
export function createRamp(rows) {
  return function (time) {
    if (time <= rows[0][0]) return rows[0][1];
    for (let i = 1; i < rows.length; i++) {
      const [end, value] = rows[i];
      if (time > end) continue;
      const [start, from] = rows[i - 1];
      return from + ((value - from) * (time - start)) / (end - start);
    }
    return rows[rows.length - 1][1];
  };
}

const STEPS_PER_SECOND = 60;
// Corners are rounded by the mean over so many steps to both sides, twice.
const ROUNDING = 14;

// A way through `places` that ends where it begins and takes `seconds`, at an
// even speed or with the `times` of the places. Returns a function that writes
// the place at any time into an array.
export function createRound(places, seconds, times) {
  const count = Math.round(seconds * STEPS_PER_SECOND);
  const starts = times ? times.slice() : [0];
  if (!times) {
    places.forEach(function (place, i) {
      const next = places[(i + 1) % places.length];
      const sides = place.map(function (value, c) {
        return next[c] - value;
      });
      starts.push(starts[i] + Math.hypot(...sides));
    });
    const whole = starts.pop();
    for (let i = 0; i < starts.length; i++) starts[i] *= seconds / whole;
  }
  const rows = [];
  for (let lap = -1; lap <= 1; lap++) {
    places.forEach(function (place, i) {
      rows.push([starts[i] + lap * seconds, ...place]);
    });
  }
  const track = createTrack(rows);
  let steps = Array.from({ length: count }, function (_, i) {
    return track(i / STEPS_PER_SECOND, []);
  });
  for (let pass = 0; pass < 2; pass++) steps = soften(steps);

  return function (time, out) {
    const at = (((time * STEPS_PER_SECOND) % count) + count) % count;
    const i = Math.floor(at);
    const a = steps[i % count];
    const b = steps[(i + 1) % count];
    for (let c = 0; c < a.length; c++) out[c] = a[c] + (b[c] - a[c]) * (at - i);
    return out;
  };
}

function soften(steps) {
  const count = steps.length;
  return steps.map(function (step, i) {
    return step.map(function (_, c) {
      let sum = 0;
      for (let k = -ROUNDING; k <= ROUNDING; k++) {
        sum += steps[(i + k + count) % count][c];
      }
      return sum / (2 * ROUNDING + 1);
    });
  });
}
