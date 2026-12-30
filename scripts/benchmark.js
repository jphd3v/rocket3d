// Plays a match in real time, with as many ships as there can be, and tells how
// long the frames took. Other programs that keep the computer busy spoil it: the
// line for an empty page shows whether they do, it should be even and near 17 ms.
//   npm run benchmark -- [level-id] [seconds]
import { hasLevelId } from '../src/levels/index.js';
import { startReviewBrowser } from './review-browser.js';

const RIVALS = 7;
const SIZE = { width: 1920, height: 1080 };
const EMPTY_FRAMES = 240;
const WARM_UP_MS = 4000;
// A frame that takes longer can be seen as a hitch.
const HITCH_MS = 33;

const levelId = process.argv[2] || 'level13';
const seconds = Number(process.argv[3] || 60);

if (!hasLevelId(levelId)) {
  console.error('Unknown level: ' + levelId);
  process.exit(1);
}

// Flies in curves with an invented gamepad, shoots, and writes down when each
// frame of the game started and how long its script took.
function prepare() {
  const request = window.requestAnimationFrame.bind(window);
  const frames = [];
  window.requestAnimationFrame = function (callback) {
    return request(function (time) {
      const start = performance.now();
      callback(time);
      if (callback.name !== 'runFrame') return;
      frames.push({ start: start, script: performance.now() - start });
      window.__frames = frames;
    });
  };
  navigator.getGamepads = function () {
    const time = performance.now() / 1000;
    const pressed = { 0: time % 3 < 1, 1: time % 5 < 0.5, 7: true };
    const buttons = Array.from({ length: 17 }, function (_, i) {
      return { pressed: Boolean(pressed[i]), value: pressed[i] ? 0.85 : 0 };
    });
    return [
      {
        id: 'benchmark',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: time,
        axes: [Math.sin(time * 0.7) * 0.6, Math.sin(time * 0.43) * 0.5, 0, 0],
        buttons: buttons,
      },
    ];
  };
}

// When each frame of a page with nothing on it started.
function watchEmpty(count) {
  return new Promise(function (resolve) {
    const starts = [];
    requestAnimationFrame(function note() {
      starts.push(performance.now());
      if (starts.length < count) requestAnimationFrame(note);
      else resolve(starts);
    });
  });
}

function getIntervals(starts) {
  return starts.slice(1).map(function (start, i) {
    return start - starts[i];
  });
}

function describe(name, values) {
  const sorted = values.toSorted(function (a, b) {
    return a - b;
  });
  const shares = [0.5, 0.95, 0.99, 1].map(function (share) {
    const index = Math.min(sorted.length - 1, sorted.length * share);
    return sorted[Math.floor(index)].toFixed(1).padStart(7);
  });
  console.log(name.padEnd(10) + shares.join('') + ' ms');
}

const browser = await startReviewBrowser();
try {
  const empty = await browser.openEmpty(SIZE);
  const emptyStarts = await empty.evaluate(watchEmpty, EMPTY_FRAMES);
  await empty.close();
  const page = await browser.openMatch(
    levelId,
    RIVALS,
    '__frames',
    SIZE,
    prepare
  );
  await page.waitForTimeout(WARM_UP_MS);
  await page.evaluate('window.__frames.length = 0');
  await page.waitForTimeout(seconds * 1000);
  const frames = await page.evaluate('window.__frames');
  const intervals = getIntervals(
    frames.map(function (frame) {
      return frame.start;
    })
  );
  const hitches = intervals.filter(function (interval) {
    return interval > HITCH_MS;
  });
  console.log(levelId + ', ' + (RIVALS + 1) + ' ships, ' + seconds + ' s');
  console.log('          median    95%    99%    max');
  describe('empty', getIntervals(emptyStarts));
  describe('frame', intervals);
  describe(
    'script',
    frames.map(function (frame) {
      return frame.script;
    })
  );
  console.log('hitches over ' + HITCH_MS + ' ms: ' + hitches.length);
} finally {
  await browser.close();
}
