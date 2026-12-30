import { PAD_BUTTONS } from './controls.js';
import {
  AXIS,
  getButtonName,
  getConnectedGamepad,
  hasStandardMapping,
  isPressed,
  readAxis,
} from './gamepad.js';
import { addElement } from './ui.js';

const STICKS = [
  { name: 'Left stick', x: AXIS.LeftX, y: AXIS.LeftY, label: 'Steer' },
  { name: 'Right stick', x: AXIS.RightX, y: AXIS.RightY, label: 'Turn camera' },
];
const STICK_THRESHOLD = 0.4;
// How long a row stays after its button is let go.
const LINGER_MS = 1400;

function isHeld(gamepad, { button, x, y }) {
  if (button !== undefined) return isPressed(gamepad, button);
  return (
    Math.hypot(readAxis(gamepad, x), readAxis(gamepad, y)) > STICK_THRESHOLD
  );
}

// Shows which buttons of the gamepad the player presses, and what they do in
// flight. Returns a function that ends it.
export function showPadGuide() {
  const guide = document.getElementById('pad-guide');
  addElement(guide, 'notice-title', 'In flight');
  const rows = PAD_BUTTONS.concat(STICKS).map(function (control) {
    const element = addElement(guide, 'pad-guide-row');
    const name = addElement(element, 'pad-guide-button');
    addElement(element, '', control.label);
    element.hidden = true;
    return { control: control, element: element, name: name, hideTime: 0 };
  });
  let isRunning = true;

  function update(now) {
    if (!isRunning) return;
    requestAnimationFrame(update);
    const gamepad = getConnectedGamepad();
    const isKnown = gamepad && hasStandardMapping(gamepad);
    let isVisible = false;
    for (const row of rows) {
      const { control, element, name } = row;
      if (isKnown && isHeld(gamepad, control)) {
        row.hideTime = now + LINGER_MS;
        if (element.hidden) {
          name.textContent =
            control.name || getButtonName(gamepad, control.button);
        }
      }
      element.hidden = now > row.hideTime;
      if (!element.hidden) isVisible = true;
    }
    guide.classList.toggle('visible', isVisible);
  }
  requestAnimationFrame(update);

  return function () {
    isRunning = false;
    guide.classList.remove('visible');
  };
}
