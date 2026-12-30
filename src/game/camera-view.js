import { clamp, shareIn } from '../math.js';

export const VIEW = {
  FIRST_PERSON: 'first-person',
  THIRD_PERSON: 'third-person',
  OBSERVER: 'observer',
};
const VIEW_ORDER = [VIEW.FIRST_PERSON, VIEW.THIRD_PERSON, VIEW.OBSERVER];

// Where each view puts the camera: how far behind the middle of the rocket and
// how high above it. The first one sits on the nose.
const DEFAULTS = {
  [VIEW.FIRST_PERSON]: { distance: -2.5, height: 0.75, angle: 0 },
  [VIEW.THIRD_PERSON]: { distance: 21, height: 5.5, angle: 0 },
  [VIEW.OBSERVER]: { distance: 26, height: 9.5, angle: -0.98 },
};

const MIN_HEIGHT = -1.5;
const MAX_HEIGHT = 8;
// All of them per physics step.
const ORBIT_SPEED = 0.018;
const HEIGHT_SPEED = 0.045;
const RESET_SPEED = 0.0667;

function isClose(a, b) {
  return Math.abs(a - b) < 0.01;
}

// Which view the player has chosen and how they have turned it.
export function createCameraView() {
  const view = {
    current: VIEW.THIRD_PERSON,
    isReversed: false,
    ...DEFAULTS[VIEW.THIRD_PERSON],
  };
  let isResetting = false;

  function cycle() {
    const index = VIEW_ORDER.indexOf(view.current) + 1;
    view.current = VIEW_ORDER[index % VIEW_ORDER.length];
    Object.assign(view, DEFAULTS[view.current]);
  }

  function handleInputs(inputs, steps) {
    if (inputs.cameraReset) {
      isResetting = true;
      return;
    }
    if (isResetting) return;

    if (inputs.cyclePerspective) cycle();

    view.isReversed = view.current !== VIEW.OBSERVER && inputs.reverseView > 0;
    view.height = clamp(
      view.height +
        (inputs.cameraHeightUp - inputs.cameraHeightDown) *
          HEIGHT_SPEED *
          steps,
      MIN_HEIGHT,
      MAX_HEIGHT
    );
    view.angle +=
      (inputs.cameraOrbitLeft - inputs.cameraOrbitRight) * ORBIT_SPEED * steps;
  }

  function updateReset(steps) {
    const target = DEFAULTS[view.current];
    const share = shareIn(RESET_SPEED, steps);
    view.distance += (target.distance - view.distance) * share;
    view.height += (target.height - view.height) * share;
    view.angle += (target.angle - view.angle) * share;
    isResetting = !(
      isClose(view.distance, target.distance) &&
      isClose(view.height, target.height) &&
      isClose(view.angle, target.angle)
    );
  }

  // Once per frame. `steps` is how many physics steps long it is, not always a
  // whole number.
  view.update = function (inputs, steps) {
    handleInputs(inputs, steps);
    if (isResetting) updateReset(steps);
  };

  // The camera position in the rocket's own coordinates.
  view.getOffset = function (target) {
    const isFacingBack = view.current === VIEW.FIRST_PERSON && view.isReversed;
    const distance = isFacingBack ? -view.distance : view.distance;
    return target.set(
      distance * Math.sin(view.angle),
      view.height,
      -distance * Math.cos(view.angle)
    );
  };

  return view;
}
