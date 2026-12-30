import {
  AXIS,
  BUTTON,
  getButtonName,
  getConnectedGamepad,
  getSeatedGamepads,
  hasStandardMapping,
  isPressed,
  readAxis,
  readButton,
} from './gamepad.js';
import { getPilotSettings } from './pilot-settings.js';

// What each key does. The first group lasts as long as the key is held.
const HELD_KEYS = {
  Space: 'thrust',
  ShiftLeft: 'turbo',
  ShiftRight: 'turbo',
  KeyX: 'fire',
  KeyC: 'fireSpecial',
  KeyE: 'flares',
  KeyQ: 'drill',
  KeyG: 'foam',
  ArrowUp: 'pitchDown',
  ArrowDown: 'pitchUp',
  ArrowLeft: 'rollLeft',
  ArrowRight: 'rollRight',
  KeyW: 'cameraHeightUp',
  KeyS: 'cameraHeightDown',
  KeyA: 'cameraOrbitLeft',
  KeyD: 'cameraOrbitRight',
};
const PRESSED_KEYS = {
  KeyV: 'nextSpecial',
  KeyB: 'previousSpecial',
  KeyL: 'swapSpecial',
  KeyM: 'toggleMusic',
  KeyN: 'toggleSfx',
  KeyR: 'cameraReset',
  KeyZ: 'cyclePerspective',
  KeyU: 'toggleHud',
  KeyY: 'toggleCrosshair',
  KeyT: 'toggleDevMode',
  KeyH: 'toggleHelp',
  KeyP: 'togglePause',
  Escape: 'toggleMenu',
};
// What each button of the gamepad does, with the words for the player. Where
// two buttons do the same, the first one is shown. Weapons are where flight
// games have them. The flares are on a shoulder, because nobody lets go of the
// stick with a missile behind. Nothing is left on a usual gamepad for the drill
// beam and the foam gun, so they work once the player gives them a button.
export const PAD_BUTTONS = [
  { button: BUTTON.RT, action: 'thrust', label: 'Thrust' },
  { button: BUTTON.LT, action: 'turbo', label: 'Turbo' },
  { button: BUTTON.RB, action: 'brake', label: 'Brake' },
  { button: BUTTON.A, action: 'fire', label: 'Bullets' },
  { button: BUTTON.B, action: 'fireSpecial', label: 'Special weapon' },
  { button: BUTTON.LB, action: 'flares', label: 'Flares' },
  { button: BUTTON.Drill, action: 'drill', label: 'Drill beam' },
  { button: BUTTON.Foam, action: 'foam', label: 'Foam gun' },
  { button: BUTTON.X, action: 'nextSpecial', label: 'Switch special' },
  { button: BUTTON.DPadRight, action: 'nextSpecial', label: 'Next special' },
  {
    button: BUTTON.DPadLeft,
    action: 'previousSpecial',
    label: 'Previous special',
  },
  { button: BUTTON.Y, action: 'swapSpecial', label: 'New special at a pad' },
  { button: BUTTON.DPadDown, action: 'reverseView', label: 'Look back' },
  { button: BUTTON.DPadUp, action: 'cyclePerspective', label: 'Change camera' },
  { button: BUTTON.RightStick, action: 'cameraReset', label: 'Reset camera' },
  { button: BUTTON.Start, action: 'togglePause', label: 'Pause' },
  { button: BUTTON.Back, action: 'toggleMenu', label: 'Menu' },
];
const SCROLLING_KEYS = [
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
];

// Values from 0 to 1.
const HELD_ACTIONS = [
  'thrust',
  'brake',
  'turbo',
  'fire',
  'fireSpecial',
  'flares',
  'drill',
  'foam',
  'pitchDown',
  'pitchUp',
  'rollLeft',
  'rollRight',
  'cameraHeightUp',
  'cameraHeightDown',
  'cameraOrbitLeft',
  'cameraOrbitRight',
  'reverseView',
];
// 1 in the one poll that follows the press.
const PRESSED_ACTIONS = [
  'nextSpecial',
  'previousSpecial',
  'swapSpecial',
  'toggleMusic',
  'toggleSfx',
  'cameraReset',
  'cyclePerspective',
  'toggleHud',
  'toggleCrosshair',
  'toggleDevMode',
  'toggleHelp',
  'togglePause',
  'toggleMenu',
];

// They have to be let go after a pause, because the buttons that close a menu
// are the same.
const TRIGGERS = ['fire', 'fireSpecial', 'flares', 'drill', 'foam'];

// The button for an action, as it is named on a gamepad. Without one it gets the
// Xbox name.
export function getPadName(action, gamepad) {
  const control = PAD_BUTTONS.find(function (candidate) {
    return candidate.action === action;
  });
  return getButtonName(gamepad, control.button);
}

export function getKeyName(action) {
  const keys = Object.assign({}, HELD_KEYS, PRESSED_KEYS);
  const code = Object.keys(keys).find(function (candidate) {
    return keys[candidate] === action;
  });
  return code.replace('Key', '');
}

// Fills in the names of the buttons in a part of the page: every element that
// names an action in `data-action`.
export function labelButtons(root, gamepad) {
  for (const element of root.querySelectorAll('[data-action]')) {
    element.textContent = getPadName(element.dataset.action, gamepad);
  }
}

function createInputs() {
  const inputs = {};
  for (const action of HELD_ACTIONS) inputs[action] = 0;
  for (const action of PRESSED_ACTIONS) inputs[action] = 0;
  return inputs;
}

// Those of a pilot who lets go of everything but the brake.
export function createRestingInputs() {
  return Object.assign(createInputs(), {
    brake: 1,
    gamepad: null,
    hasKeyboard: true,
  });
}

function isFormControl(target) {
  return (
    target instanceof Element &&
    target.closest('input, textarea, select, button') !== null
  );
}

function readGamepad(gamepad, pad) {
  for (const action in pad) pad[action] = 0;
  if (!gamepad || !hasStandardMapping(gamepad)) return;

  for (const { button, action } of PAD_BUTTONS) {
    if (isPressed(gamepad, button)) pad[action] = 1;
  }
  pad.thrust = readButton(gamepad, BUTTON.RT);
  const leftX = readAxis(gamepad, AXIS.LeftX);
  const leftY = readAxis(gamepad, AXIS.LeftY);
  const rightX = readAxis(gamepad, AXIS.RightX);
  const rightY = readAxis(gamepad, AXIS.RightY);
  pad.rollRight = Math.max(leftX, 0);
  pad.rollLeft = Math.max(-leftX, 0);
  pad.pitchUp = Math.max(leftY, 0);
  pad.pitchDown = Math.max(-leftY, 0);
  pad.cameraOrbitRight = Math.max(rightX, 0);
  pad.cameraOrbitLeft = Math.max(-rightX, 0);
  pad.cameraHeightDown = Math.max(rightY, 0);
  pad.cameraHeightUp = Math.max(-rightY, 0);
}

// Returns a function that reads the keyboard and the gamepads: the inputs of
// each player, in the same objects every time. `gamepad` (or null) and
// `hasKeyboard` tell what a player has. The keyboard is for the first one without
// a gamepad, or else shares the ship of the first player.
export function initControls(playerCount) {
  const keys = createInputs();
  const seats = Array.from({ length: playerCount }, function () {
    return {
      pad: createInputs(),
      wasPressed: createInputs(),
      isLocked: createInputs(),
    };
  });
  const players = seats.map(createInputs);
  let wasPaused = false;

  window.addEventListener('keydown', function (event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.repeat) return;
    if (isFormControl(event.target) && event.code !== 'Escape') return;
    const action = HELD_KEYS[event.code] || PRESSED_KEYS[event.code];
    if (!action) return;
    keys[action] = 1;
    if (SCROLLING_KEYS.includes(event.code)) event.preventDefault();
  });
  window.addEventListener('keyup', function (event) {
    const action = HELD_KEYS[event.code];
    if (action) keys[action] = 0;
  });
  // Another window hears it when a key is let go there.
  window.addEventListener('blur', function () {
    for (const action in keys) keys[action] = 0;
  });

  function readPlayer(index, gamepad, hasKeyboard) {
    const { pad, wasPressed, isLocked } = seats[index];
    const inputs = players[index];
    readGamepad(gamepad, pad);
    for (const action of TRIGGERS) {
      if (!pad[action]) isLocked[action] = 0;
      else if (wasPaused) isLocked[action] = 1;
      if (isLocked[action]) pad[action] = 0;
    }
    for (const action of HELD_ACTIONS) {
      inputs[action] = Math.max(hasKeyboard ? keys[action] : 0, pad[action]);
    }
    if (getPilotSettings(index).pushesUp) {
      const { pitchDown, pitchUp } = inputs;
      inputs.pitchDown = pitchUp;
      inputs.pitchUp = pitchDown;
    }
    for (const action of PRESSED_ACTIONS) {
      const isNew = pad[action] && !wasPressed[action];
      inputs[action] = (hasKeyboard && keys[action]) || isNew ? 1 : 0;
      wasPressed[action] = pad[action];
    }
    inputs.gamepad = gamepad;
    inputs.hasKeyboard = hasKeyboard;
  }

  return function (isPaused) {
    if (playerCount === 1) readPlayer(0, getConnectedGamepad(), true);
    else {
      const gamepads = getSeatedGamepads(playerCount);
      const typist = Math.max(0, gamepads.indexOf(null));
      for (let i = 0; i < playerCount; i++) {
        readPlayer(i, gamepads[i], i === typist);
      }
    }
    for (const action of PRESSED_ACTIONS) keys[action] = 0;
    wasPaused = isPaused;
    return players;
  };
}
