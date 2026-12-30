// Browsers keep sound silent until the player has pressed a key or clicked. A
// button of a gamepad doesn't count in all of them. This wakes the sound with
// the first press that does, and tells the player as long as one is missing.
const PRESS_EVENTS = ['keydown', 'pointerdown', 'pointerup'];
const CHECK_MS = 400;
// A sound that is allowed needs a moment to start.
const PATIENCE_MS = 1200;

const sources = [];

function isAsleep({ context, isWanted }) {
  return isWanted() && context.state !== 'running';
}

function wake() {
  for (const source of sources) {
    if (isAsleep(source)) source.context.resume();
  }
}

// Some presses, such as those on a gamepad in Chrome, count without an event.
function hasPressed() {
  return Boolean(navigator.userActivation?.hasBeenActive);
}

function watch() {
  const hint = document.getElementById('sound-hint');
  let sleepingMs = 0;
  setInterval(function () {
    if (!document.hasFocus()) return;
    const isSilent = sources.some(isAsleep);
    if (isSilent && hasPressed()) wake();
    sleepingMs = isSilent ? sleepingMs + CHECK_MS : 0;
    hint.classList.toggle('visible', sleepingMs > PATIENCE_MS);
  }, CHECK_MS);
  // The menu keeps its keys to itself, so this has to listen before it.
  for (const type of PRESS_EVENTS) window.addEventListener(type, wake, true);
}

function always() {
  return true;
}

// Keeps an audio context running while the window is in front and `isWanted()`
// returns true.
export function keepAwake(context, isWanted = always) {
  if (sources.length === 0) watch();
  sources.push({ context: context, isWanted: isWanted });
  wake();
}
