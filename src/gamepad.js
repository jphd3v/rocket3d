import { applyLayout, getPrintedNames } from './gamepad-layout.js';
import { windowStorage } from './storage.js';

// By their number in the standard layout, and beyond it those that only a layout of
// the player's own can fill.
export const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  Back: 8,
  Start: 9,
  RightStick: 11,
  DPadUp: 12,
  DPadDown: 13,
  DPadLeft: 14,
  DPadRight: 15,
  Drill: 16,
  Foam: 17,
};

export const AXIS = {
  LeftX: 0,
  LeftY: 1,
  RightX: 2,
  RightY: 3,
};

// What is printed on the buttons, by the number of the button.
const XBOX_NAMES = [
  'A',
  'B',
  'X',
  'Y',
  'LB',
  'RB',
  'LT',
  'RT',
  'Back',
  'Start',
  'LS',
  'RS',
];
const SONY_NAMES = [
  '✕',
  '○',
  '□',
  '△',
  'L1',
  'R1',
  'L2',
  'R2',
  'Share',
  'Options',
  'L3',
  'R3',
];
const SHARED_NAMES = {
  [BUTTON.DPadUp]: 'D-pad ↑',
  [BUTTON.DPadDown]: 'D-pad ↓',
  [BUTTON.DPadLeft]: 'D-pad ←',
  [BUTTON.DPadRight]: 'D-pad →',
};
const STICK_NAMES = ['Left stick', 'Right stick'];
// The number of the maker, which browsers put into the id of a gamepad.
const SONY = /\b0?54c\b/i;

// The name of a button that a gamepad doesn't have.
export const NO_BUTTON = '–';

const DEADZONE = 0.1;

// Which one the player holds, as an index of getGamepads().
let currentIndex = -1;

const SEATS_KEY = 'rocket3d.seats';
// The same for each of the players who share the screen, -1 for none.
let seats = null;
const seated = [];
const present = [];

// All of them, by their index, each with the layout that the player has set up.
function getGamepads() {
  const gamepads = navigator.getGamepads();
  present.length = gamepads.length;
  for (let i = 0; i < gamepads.length; i++) {
    present[i] = applyLayout(gamepads[i]);
  }
  return present;
}

export function isPressing(gamepad) {
  return gamepad.buttons.some(function (button) {
    return button.pressed;
  });
}

// The gamepad in use, or null. Browsers can list several, also ones that have
// gone silent, so it changes to another one when a button is pressed there.
export function getConnectedGamepad() {
  const gamepads = getGamepads();
  let current = gamepads[currentIndex];
  if (!isPresent(current)) current = null;
  for (const gamepad of gamepads) {
    if (!isPresent(gamepad) || gamepad === current) continue;
    const isNewer =
      !current ||
      (isPressing(gamepad) && gamepad.timestamp > current.timestamp);
    if (isNewer) current = gamepad;
  }
  currentIndex = current ? current.index : -1;
  return current;
}

function isPresent(gamepad) {
  return gamepad !== null && gamepad !== undefined && gamepad.connected;
}

// The seat that a gamepad gets: a free one, or that of the gamepad which has
// been silent for longest.
function findSeat(gamepads) {
  let best = 0;
  let oldest = Number.POSITIVE_INFINITY;
  for (let i = 0; i < seats.length; i++) {
    const gamepad = gamepads[seats[i]];
    if (!isPresent(gamepad)) return i;
    if (gamepad.timestamp >= oldest) continue;
    oldest = gamepad.timestamp;
    best = i;
  }
  return best;
}

// The gamepads of players who share the screen, in the order in which they first
// pressed a button; null for a player who has none. They keep their seats from
// level to level.
export function getSeatedGamepads(count) {
  if (!seats) {
    seats = JSON.parse(windowStorage.read(SEATS_KEY)) || [];
    while (seats.length < count) seats.push(-1);
  }
  const gamepads = getGamepads();
  for (const gamepad of gamepads) {
    if (!isPresent(gamepad) || seats.includes(gamepad.index)) continue;
    if (!hasStandardMapping(gamepad) || !isPressing(gamepad)) continue;
    seats[findSeat(gamepads)] = gamepad.index;
    windowStorage.write(SEATS_KEY, JSON.stringify(seats));
  }
  for (let i = 0; i < count; i++) {
    const gamepad = gamepads[seats[i]];
    seated[i] = isPresent(gamepad) ? gamepad : null;
  }
  return seated;
}

// Without it nothing is known about the buttons of a gamepad, until the player has
// set it up.
export function hasStandardMapping(gamepad) {
  return gamepad.mapping === 'standard';
}

function getStandardName(gamepad, button) {
  const isSony = gamepad !== null && SONY.test(gamepad.id);
  const names = isSony ? SONY_NAMES : XBOX_NAMES;
  return names[button] || SHARED_NAMES[button];
}

// What a gamepad calls the source of a layout, see gamepad-layout.js.
export function getSourceName(gamepad, source, isStandard) {
  if (!source) return NO_BUTTON;
  const { button, axis, full, at } = source;
  const printed = getPrintedNames(gamepad);
  if (at !== undefined) return 'D-pad';
  if (printed && printed.axes[axis]) return printed.axes[axis];
  if (button === undefined && isStandard) {
    const arrows = axis % 2 === 0 ? '←→' : '↑↓';
    return STICK_NAMES[axis >> 1] + ' ' + arrows[full > 0 ? 1 : 0];
  }
  if (button === undefined) return 'Axis ' + (axis + 1);
  const name = isStandard
    ? getStandardName(gamepad, button)
    : printed?.buttons[button];
  return name || 'Button ' + (button + 1);
}

// `gamepad` may be null.
export function getButtonName(gamepad, button) {
  const layout = gamepad?.layout;
  if (!layout) return getStandardName(gamepad, button) || NO_BUTTON;
  return getSourceName(gamepad, layout.buttons[button], layout.isStandard);
}

export function readButton(gamepad, button) {
  const state = gamepad.buttons[button];
  return state ? state.value : 0;
}

export function isPressed(gamepad, button) {
  return readButton(gamepad, button) > 0.5;
}

export function readAxis(gamepad, axis) {
  const value = gamepad.axes[axis] || 0;
  return Math.abs(value) < DEADZONE ? 0 : value;
}
