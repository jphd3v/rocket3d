import { getConnectedGamepad, hasStandardMapping } from './gamepad.js';
import { showToast } from './ui.js';
import { storage } from './storage.js';

// Short enough that a press gets its answer at once.
const CHECK_MS = 100;
const QUIET_MS = 8000;
const REMINDER_DELAY_MS = 3000;
const USED_KEY = 'rocket3d.usesGamepad';
export const GAMEPAD_READY = 'Gamepad ready';

let lastTimestamp = 0;
let heardTime = Number.NEGATIVE_INFINITY;
// Whether the player was told that the gamepad doesn't work, and waits to hear
// that it does.
let isMissed = false;

function isHeard() {
  return performance.now() - heardTime < QUIET_MS;
}

// Since the page was loaded.
function hasBeenHeard() {
  return heardTime > Number.NEGATIVE_INFINITY;
}

// Browsers hide a gamepad from a page until a button is pressed on it, again
// after each load of the page.
export function describeGamepad() {
  const gamepad = getConnectedGamepad();
  if (!gamepad) return 'No gamepad seen: press a button on it';
  if (!hasStandardMapping(gamepad)) {
    return 'Unknown gamepad: hold one of its buttons in the menu to set it up';
  }
  if (gamepad.isGuess) {
    return 'Unknown gamepad: if buttons are wrong, hold one in the menu';
  }
  return isHeard()
    ? GAMEPAD_READY
    : 'Gamepad is silent: press a button, or turn it off and on';
}

export function watchGamepad() {
  function check() {
    if (document.hidden) return;
    const gamepad = getConnectedGamepad();
    const timestamp = gamepad ? gamepad.timestamp : 0;
    // A browser can list a gamepad with its first values and then get nothing
    // more from it, so only a change after that counts.
    if (lastTimestamp > 0 && timestamp > lastTimestamp) {
      if (!hasBeenHeard()) storage.write(USED_KEY, 'true');
      heardTime = performance.now();
      if (isMissed) showToast('Gamepad', describeGamepad());
      isMissed = false;
    }
    if (!gamepad && lastTimestamp > 0) {
      isMissed = true;
      showToast('Gamepad lost', describeGamepad());
    }
    lastTimestamp = timestamp;
  }

  check();
  setInterval(check, CHECK_MS);
}

// Only for somebody who has played with a gamepad before, and doesn't fly with it
// when the flight has begun.
export function remindOfGamepad() {
  if (!storage.read(USED_KEY)) return;
  setTimeout(function () {
    const gamepad = getConnectedGamepad();
    if (gamepad && hasBeenHeard() && hasStandardMapping(gamepad)) return;
    isMissed = true;
    showToast('Gamepad', describeGamepad());
  }, REMINDER_DELAY_MS);
}
