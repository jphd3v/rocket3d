import { PAD_BUTTONS } from './controls.js';
import { AXIS, getSourceName, isPressing } from './gamepad.js';
import {
  AXIS_COUNT,
  BUTTON_COUNT,
  forgetLayout,
  getDefaultLayout,
  getLayout,
  hasLayout,
  isHatAtRest,
  setLayout,
} from './gamepad-layout.js';
import { addElement } from './ui.js';

const SKIP_MS = 7000;
// How long nothing may move before a control counts as let go.
const QUIET_MS = 150;
const JITTER = 0.1;
// How far an axis has to move to be the answer, and to be back again.
const MOVED = 0.5;
const RETURNED = 0.25;
const REQUIRED = ['thrust', 'fire', 'fireSpecial'];

function askStick(axis, side, label, prompt, isRequired) {
  return { axis, side, label, prompt, isRequired };
}

// The two directions of an axis follow each other: a stick answers for both at
// once. The buttons are asked for by what they do, because many gamepads only have
// numbers on them.
const STEER = [
  askStick(AXIS.LeftX, 'plus', 'Steer right', 'Push the stick right', true),
  askStick(AXIS.LeftX, 'minus', 'Steer left', 'Push the stick left', true),
  askStick(AXIS.LeftY, 'plus', 'Stick back', 'Pull the stick back', true),
  askStick(AXIS.LeftY, 'minus', 'Stick forward', 'Push it forward', true),
];
const LOOK = [
  askStick(AXIS.RightX, 'plus', 'Camera right', 'Second stick right', false),
  askStick(AXIS.RightX, 'minus', 'Camera left', 'Second stick left', false),
  askStick(AXIS.RightY, 'plus', 'Camera down', 'Second stick back', false),
  askStick(AXIS.RightY, 'minus', 'Camera up', 'Second stick forward', false),
];
const BUTTONS = PAD_BUTTONS.filter(function ({ action }, i) {
  const first = PAD_BUTTONS.findIndex(function (other) {
    return other.action === action;
  });
  return first === i;
}).map(function ({ button, action, label }) {
  const isRequired = REQUIRED.includes(action);
  return { button, label, prompt: 'Press the button for ' + label, isRequired };
});
const STEPS = STEER.concat(BUTTONS, LOOK);

function findRaw(index) {
  return navigator.getGamepads()[index] || null;
}

function isSameSource(a, b) {
  if (!a || !b) return false;
  return (
    a.button === b.button &&
    a.axis === b.axis &&
    a.full === b.full &&
    a.at === b.at
  );
}

// Whether its other direction is known as well: a trigger has none.
function isStick(source) {
  return source?.full !== undefined && Math.abs(source.rest) < MOVED;
}

function turnAround(source) {
  return { ...source, full: -source.full };
}

// Gives a source to a control. Whatever had it gets the old one instead.
function assign(answers, index, source) {
  const other = answers.findIndex(function (candidate) {
    return isSameSource(candidate, source);
  });
  if (other >= 0) answers[other] = answers[index];
  answers[index] = source;
}

// Watches one gamepad as the browser reports it. `poll` returns the source that
// the player has pressed and let go again, or null.
function createListener(index) {
  let rest = null;
  let previous = null;
  let quietTime = 0;
  // What was pressed: { button } or { axis, value }.
  let pressed = null;

  function isQuiet(gamepad, now) {
    const isStill =
      previous !== null &&
      !isPressing(gamepad) &&
      gamepad.axes.every(function (value, i) {
        return Math.abs(value - previous[i]) < JITTER;
      });
    if (!isStill) {
      previous = Array.from(gamepad.axes);
      quietTime = now;
    }
    return now - quietTime >= QUIET_MS;
  }

  function findPressed(gamepad) {
    const button = gamepad.buttons.findIndex(function ({ value }) {
      return value > MOVED;
    });
    if (button >= 0) return { button: button };
    const axis = gamepad.axes.findIndex(function (value, i) {
      return Math.abs(value - rest[i]) > MOVED;
    });
    return axis >= 0 ? { axis: axis, value: gamepad.axes[axis] } : null;
  }

  // A trigger that rests at -1 can report 0 until it moves for the first time. Pulled
  // slowly it then seems to go to -1 at first, but no stick goes on to the other end.
  function noticeTrigger({ axes }) {
    const { axis, value } = pressed;
    if (axis === undefined || rest[axis] !== 0) return;
    if (value > 0 || axes[axis] < MOVED) return;
    rest[axis] = -1;
    pressed.value = axes[axis];
  }

  function isBack(gamepad) {
    const { axis, value } = pressed;
    if (axis === undefined) return true;
    const way = Math.sign(value - rest[axis]);
    return (gamepad.axes[axis] - rest[axis]) * way < RETURNED;
  }

  // A trigger may report 0 until it moves for the first time, so its rest is what
  // it comes back to.
  function describe() {
    const { button, axis, value } = pressed;
    if (axis === undefined) return { button: button };
    if (isHatAtRest(rest[axis])) return { axis: axis, at: value };
    const full = value > rest[axis] ? 1 : -1;
    return { axis: axis, rest: rest[axis], full: full };
  }

  return {
    poll: function (now) {
      const gamepad = findRaw(index);
      if (!gamepad) return null;
      if (rest && !pressed) pressed = findPressed(gamepad);
      if (pressed) noticeTrigger(gamepad);
      if (!isQuiet(gamepad, now)) return null;
      if (rest && !pressed) return null;
      if (pressed && !isBack(gamepad)) return null;
      rest = Array.from(gamepad.axes);
      if (!pressed) return null;
      const source = describe();
      pressed = null;
      return source;
    },
    isWaiting: function () {
      return rest !== null && pressed === null;
    },
  };
}

// The menu page that shows what each control of a gamepad does. The player changes
// one of them, or is asked for all one after the other. `sounds` see game-menu.js.
// `onChange` is called when other rows of the page can be chosen, with the one that
// the player was at, if any.
export function createGamepadSetup(sounds, onChange) {
  const view = document.getElementById('menu-buttons-view');
  const prompt = document.getElementById('setup-prompt');
  const note = document.getElementById('setup-note');
  const skipButton = document.getElementById('setup-skip');
  const skipLabel = document.getElementById('setup-skip-label');
  const countdown = document.getElementById('setup-countdown');
  const allButton = document.getElementById('setup-all');
  const resetButton = document.getElementById('setup-reset');
  const list = document.getElementById('setup-list');
  const rows = STEPS.map(function ({ label }, i) {
    const row = document.createElement('button');
    row.className = 'menu-list-item setup-row';
    addElement(row, '', label);
    const name = addElement(row, 'hint-key');
    list.appendChild(row);
    row.addEventListener('click', function () {
      ask(i, false);
    });
    return { row: row, name: name };
  });
  // The sources of the controls, by step.
  let answers = [];
  let isAsking = false;
  // Whether all controls are asked for, or only the one of `step`.
  let isRound = false;
  // As the browser reports it, or null until one is chosen.
  let gamepad = null;
  let listener = null;
  let step = 0;
  let skipTime = 0;
  let mustLetGo = false;

  function show() {
    const isChoosing = isAsking && !gamepad;
    view.classList.toggle('is-asking', isAsking);
    list.hidden = !gamepad;
    resetButton.disabled = !gamepad || !hasLayout(gamepad);
    skipButton.hidden = isChoosing || (isRound && STEPS[step].isRequired);
    skipLabel.textContent = isRound ? 'SKIP' : 'LEAVE IT AS IT IS';
    note.textContent = '';
    prompt.textContent = isChoosing
      ? 'Press any button on the gamepad'
      : STEPS[step].prompt;
    rows.forEach(function ({ row, name }, i) {
      const isStandard = gamepad?.mapping === 'standard';
      row.disabled = isAsking;
      row.classList.toggle('is-current', isAsking && i === step);
      name.textContent = getSourceName(gamepad, answers[i], isStandard);
    });
    if (gamepad) rows[step].row.scrollIntoView({ block: 'nearest' });
    onChange(gamepad && !isAsking ? rows[step].row : null);
  }

  function ask(index, isOneOfAll) {
    isAsking = true;
    isRound = isOneOfAll;
    step = index;
    skipTime = 0;
    listener = createListener(gamepad.index);
    show();
  }

  function askForAll(index) {
    gamepad = findRaw(index);
    answers = [];
    ask(0, true);
  }

  // Shows what the controls are at the moment.
  function showLayout() {
    const { buttons, axes } = getLayout(gamepad);
    answers = STEPS.map(function ({ button, axis, side }) {
      return button === undefined ? axes[axis][side] : buttons[button];
    });
    isAsking = false;
    show();
  }

  function choose(index) {
    gamepad = findRaw(index);
    step = 0;
    if (getLayout(gamepad)) showLayout();
    else askForAll(index);
  }

  function findSource(wanted) {
    return answers[
      STEPS.findIndex(function (candidate) {
        return (
          candidate.button === wanted.button &&
          candidate.axis === wanted.axis &&
          candidate.side === wanted.side
        );
      })
    ];
  }

  // What nobody was asked for or what was skipped stays as it was on a gamepad
  // with the standard layout, unless the player uses it for something else.
  function findUsual(source) {
    if (gamepad.mapping !== 'standard') return null;
    const isTaken = answers.some(function (candidate) {
      return isSameSource(candidate, source);
    });
    return isTaken ? null : source;
  }

  function save() {
    const usual = getDefaultLayout(gamepad);
    const buttons = Array.from({ length: BUTTON_COUNT }, function (_, button) {
      return findSource({ button }) || findUsual(usual?.buttons[button]);
    });
    const axes = Array.from({ length: AXIS_COUNT }, function (_, axis) {
      const { plus, minus } = usual?.axes[axis] || {};
      return {
        plus: findSource({ axis, side: 'plus' }) || findUsual(plus),
        minus: findSource({ axis, side: 'minus' }) || findUsual(minus),
      };
    });
    const isStandard = gamepad.mapping === 'standard';
    setLayout(gamepad, { isStandard, buttons, axes });
    sounds.menuSelect();
    if (isRound) step = 0;
    showLayout();
  }

  function answer(source) {
    answers[step] = source;
    const { side } = STEPS[step];
    // The other direction of a stick needs no question of its own.
    if (side === 'plus') {
      if (isStick(source)) answers[step + 1] = turnAround(source);
      if (isStick(source) || !source) step++;
    }
    step++;
    skipTime = 0;
    if (step < STEPS.length) show();
    else save();
  }

  function refuse(owner) {
    note.textContent = 'That one is for ' + STEPS[owner].label + ' already';
  }

  // Changes only the control that is asked for.
  function change(source) {
    const next = answers.slice();
    const { side } = STEPS[step];
    assign(next, step, source);
    if (side && isStick(source)) {
      assign(next, side === 'plus' ? step + 1 : step - 1, turnAround(source));
    }
    const lost = STEPS.findIndex(function ({ isRequired }, i) {
      return isRequired && answers[i] && !next[i];
    });
    if (lost >= 0) {
      refuse(lost);
      return;
    }
    answers = next;
    save();
  }

  function take(source) {
    skipTime = 0;
    if (!isRound) {
      change(source);
      return;
    }
    const other = answers.findIndex(function (candidate) {
      return isSameSource(candidate, source);
    });
    if (other >= 0) {
      refuse(other);
      return;
    }
    sounds.menuChange();
    answer(source);
  }

  function skip() {
    if (isRound) answer(null);
    else showLayout();
  }

  function countDown(now) {
    if (skipButton.hidden) return;
    const left = skipTime === 0 ? SKIP_MS : skipTime - now;
    countdown.textContent = `in ${Math.max(0, Math.ceil(left / 1000))} s`;
    if (!listener.isWaiting()) skipTime = 0;
    else if (skipTime === 0) skipTime = now + SKIP_MS;
    else if (now > skipTime) skip();
  }

  function waitForChoice() {
    const pressing = Array.from(navigator.getGamepads()).find(
      function (candidate) {
        return candidate && isPressing(candidate);
      }
    );
    if (!pressing) mustLetGo = false;
    else if (!mustLetGo) choose(pressing.index);
  }

  allButton.addEventListener('click', function () {
    askForAll(gamepad.index);
  });
  skipButton.addEventListener('click', skip);
  resetButton.addEventListener('click', function () {
    forgetLayout(gamepad);
    choose(gamepad.index);
  });

  return {
    askForAll: askForAll,
    // When the page opens. With more than one gamepad the player presses a button
    // on the one that is meant.
    open: function () {
      const present = Array.from(navigator.getGamepads()).filter(Boolean);
      if (present.length === 1) {
        choose(present[0].index);
        return;
      }
      gamepad = null;
      isAsking = true;
      mustLetGo = true;
      show();
    },
    close: function () {
      isAsking = false;
      gamepad = null;
    },
    // Ends the questions. Returns false when there is nothing to go back to on
    // this page.
    cancel: function () {
      if (!isAsking || !gamepad || !getLayout(gamepad)) return false;
      showLayout();
      return true;
    },
    isAsking: function () {
      return isAsking;
    },
    // Once per frame while it asks.
    update: function (now) {
      if (!gamepad) {
        waitForChoice();
        return;
      }
      const source = listener.poll(now);
      if (source) take(source);
      else countDown(now);
    },
  };
}
