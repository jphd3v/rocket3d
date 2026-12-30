import { clamp01 } from './math.js';
import { storage } from './storage.js';

const LAYOUTS_KEY = 'rocket3d.gamepads.v1';
// Of the standard layout, without the button in the middle, which belongs to the
// system, and two that only the game knows, see BUTTON in gamepad.js.
const STANDARD_BUTTONS = 16;
export const BUTTON_COUNT = 18;
export const AXIS_COUNT = 4;
// Some browsers report a D-pad as one axis, with eight values from -1 to 1 for its
// directions, clockwise, and one beyond them while it is let go.
const HAT_STEP = 2 / 7;
const HAT_ROUND = 8 * HAT_STEP;
const HAT_LIMIT = 1.05;
// Gamepads that browsers don't know mostly have their stick and their first ten
// buttons in the order of the standard layout. Beyond that any guess is wrong
// too often, and an axis that is a trigger would turn the camera for ever.
const GUESSED_BUTTONS = 10;
const GUESSED_AXES = 2;
const LEAST_BUTTONS = 8;

// By the id of the gamepad: { isStandard, buttons, axes }. `buttons` has a source
// for each button of the standard layout, or null, `axes` a { plus, minus } of
// sources for each axis.
//
// A source is one of
//   { button }            a button
//   { axis, rest, full }  a stick or a trigger, by its values when it is let go
//                         and when it is all the way there
//   { axis, at }          a direction of a D-pad that is one axis
let layouts = null;
const USUAL = createPlainLayout(STANDARD_BUTTONS, AXIS_COUNT, true);
const GUESS = createPlainLayout(GUESSED_BUTTONS, GUESSED_AXES, false);
// Gamepads that are known but have no standard layout in the browser. The numbers are
// those of Firefox on a Mac: `id` begins with the maker and the model, and how many
// buttons and axes there are tells it from other browsers, which have another order.
// `names` are what is printed on them, by the numbers of the browser.
const PRESETS = [
  {
    // 8BitDo Pro 2, switched to D, by Bluetooth.
    id: '2dc8-6006-',
    buttonCount: 16,
    axisCount: 7,
    layout: createLayout(
      [1, 0, 4, 3, 6, 7, createTrigger(6), createTrigger(5), 10, 11, 13, 14],
      0,
      [5, 2],
      [1, 2, 3, 4]
    ),
    names: {
      buttons: {
        0: 'A',
        1: 'B',
        // The paddles on the back, as the right hand and the left one reach them.
        2: 'P1',
        3: 'X',
        4: 'Y',
        5: 'P2',
        6: 'L',
        7: 'R',
        10: 'Select',
        11: 'Start',
        13: 'L3',
        14: 'R3',
      },
      axes: {
        1: 'Left stick',
        2: 'Left stick',
        3: 'Right stick',
        4: 'Right stick',
        5: 'R2',
        6: 'L2',
      },
    },
  },
];
// The gamepads as the rest of the game sees them, by their index.
const wrapped = [];

// Every button and axis is what its number says, as far as they go.
function createPlainLayout(buttonCount, axisCount, isStandard) {
  return {
    isStandard: isStandard,
    buttons: Array.from({ length: BUTTON_COUNT }, function (_, button) {
      return button < buttonCount ? { button } : null;
    }),
    axes: Array.from({ length: AXIS_COUNT }, function (_, axis) {
      const isThere = axis < axisCount;
      return {
        plus: isThere ? { axis, rest: 0, full: 1 } : null,
        minus: isThere ? { axis, rest: 0, full: -1 } : null,
      };
    }),
  };
}

function createTrigger(axis) {
  return { axis, rest: -1, full: 1 };
}

// `buttons` are the numbers or sources of the first ones up to the sticks, `hat` is
// the axis of the D-pad, `tools` are the buttons of the drill beam and the foam gun,
// and `sticks` are the axes of the two sticks.
function createLayout(buttons, hat, tools, sticks) {
  const directions = [-1, 1 / 7, 5 / 7, -3 / 7].map(function (at) {
    return { axis: hat, at: at };
  });
  function toSource(button) {
    return typeof button === 'number' ? { button } : button;
  }
  return {
    isStandard: false,
    buttons: buttons.map(toSource).concat(directions, tools.map(toSource)),
    axes: sticks.map(function (axis) {
      return {
        plus: { axis, rest: 0, full: 1 },
        minus: { axis, rest: 0, full: -1 },
      };
    }),
  };
}

function findPreset({ id, buttons, axes }) {
  return PRESETS.find(function (preset) {
    return (
      id.startsWith(preset.id) &&
      buttons.length === preset.buttonCount &&
      axes.length === preset.axisCount
    );
  });
}

// What is printed on a gamepad that is known, { buttons, axes } by the numbers of the
// browser, or undefined.
export function getPrintedNames(gamepad) {
  return gamepad.printedNames || findPreset(gamepad)?.names;
}

// The layout of a gamepad that nobody has set up, or null when it has too little
// to guess from.
export function getDefaultLayout(gamepad) {
  const { mapping, buttons, axes } = gamepad;
  if (mapping === 'standard') return USUAL;
  const preset = findPreset(gamepad);
  if (preset) return preset.layout;
  const isLikely =
    buttons.length >= LEAST_BUTTONS && axes.length >= GUESSED_AXES;
  return isLikely ? GUESS : null;
}

export function getLayout(gamepad) {
  return getLayouts()[gamepad.id] || getDefaultLayout(gamepad);
}

function getLayouts() {
  if (!layouts) layouts = JSON.parse(storage.read(LAYOUTS_KEY)) || {};
  return layouts;
}

function saveLayouts() {
  storage.write(LAYOUTS_KEY, JSON.stringify(layouts));
}

export function hasLayout({ id }) {
  return getLayouts()[id] !== undefined;
}

export function setLayout({ id }, layout) {
  getLayouts()[id] = layout;
  saveLayouts();
}

export function forgetLayout({ id }) {
  delete getLayouts()[id];
  saveLayouts();
}

export function isHatAtRest(value) {
  return Math.abs(value) > HAT_LIMIT;
}

function readHat(value, at) {
  // Before the first press some report 0, which is no direction.
  if (value === 0 || isHatAtRest(value)) return 0;
  const off = Math.abs(value - at);
  // The directions beside it count as well, because they are diagonals.
  return Math.min(off, HAT_ROUND - off) < HAT_STEP * 1.2 ? 1 : 0;
}

// A trigger that rests at -1 can report 0 until it moves for the first time.
function isAsleep(value, { axis, rest }, hasMoved) {
  if (value !== 0) hasMoved[axis] = true;
  return Math.abs(rest) > 0.5 && !hasMoved[axis];
}

function readSource(gamepad, source, hasMoved) {
  if (!source) return 0;
  const { button, axis, rest, full, at } = source;
  if (button !== undefined) return gamepad.buttons[button]?.value || 0;
  const value = gamepad.axes[axis] || 0;
  if (at !== undefined) return readHat(value, at);
  if (isAsleep(value, source, hasMoved)) return 0;
  return clamp01((value - rest) / (full - rest));
}

function createWrapper() {
  return {
    buttons: Array.from({ length: BUTTON_COUNT }, function () {
      return { pressed: false, value: 0 };
    }),
    axes: new Array(AXIS_COUNT).fill(0),
    mapping: 'standard',
    layout: null,
    printedNames: undefined,
    isGuess: false,
    // By the axes of the gamepad itself.
    hasMoved: [],
  };
}

// The gamepad with the buttons and axes of the standard layout, or as it is when
// nothing is known about it. It is the same object each time.
export function applyLayout(gamepad) {
  const layout = gamepad && getLayout(gamepad);
  if (!layout) return gamepad;
  const { index } = gamepad;
  if (!wrapped[index]) wrapped[index] = createWrapper();
  const wrapper = wrapped[index];
  const { hasMoved } = wrapper;
  wrapper.index = index;
  wrapper.connected = gamepad.connected;
  wrapper.timestamp = gamepad.timestamp;
  if (wrapper.id !== gamepad.id) {
    wrapper.printedNames = findPreset(gamepad)?.names;
    hasMoved.length = 0;
  }
  wrapper.id = gamepad.id;
  wrapper.layout = layout;
  wrapper.isGuess = layout === GUESS;
  for (let i = 0; i < BUTTON_COUNT; i++) {
    const button = wrapper.buttons[i];
    button.value = readSource(gamepad, layout.buttons[i], hasMoved);
    button.pressed = button.value > 0.5;
  }
  for (let i = 0; i < AXIS_COUNT; i++) {
    const { plus, minus } = layout.axes[i];
    wrapper.axes[i] =
      readSource(gamepad, plus, hasMoved) -
      readSource(gamepad, minus, hasMoved);
  }
  return wrapper;
}
