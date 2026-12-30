import { buildInfo } from 'virtual:build-info';
import { labelButtons } from './controls.js';
import { isSigningIn } from './family-code.js';
import {
  canBeFullscreen,
  isFullscreen,
  toggleFullscreen,
  watchFullscreen,
} from './fullscreen.js';
import {
  drawLuck,
  FAMILY_ROOM,
  getInviteLink,
  HAS_ROOMS,
  leaveGame,
  rememberGame,
  startGame,
} from './game-config.js';
import {
  AXIS,
  BUTTON,
  getConnectedGamepad,
  hasStandardMapping,
  getButtonName,
  isPressed,
  isPressing,
  readAxis,
} from './gamepad.js';
import { createGamepadSetup } from './gamepad-setup.js';
import { describeGamepad, GAMEPAD_READY } from './gamepad-status.js';
import { createLoadoutPage } from './loadout-page.js';
import { createMatchPage } from './match-page.js';
import { drawMatchResults } from './match-results.js';
import { playMenuFilm } from './menu-film.js';
import { createPilotPage } from './pilot-page.js';
import { animate, bump, press } from './pop.js';
import { createRoomWatch } from './room-watch.js';

const LAUNCH_MS = 780;
// Pixels per press.
const HELP_SCROLL = 120;
const STICK_THRESHOLD = 0.45;
// How long a button of an unknown gamepad has to be held for its setup.
const SETUP_HOLD_MS = 2000;
const KEY_ACTIONS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'select',
  NumpadEnter: 'select',
  Escape: 'back',
};
const PAD_ACTIONS = {
  up: { button: BUTTON.DPadUp, axis: AXIS.LeftY, direction: -1 },
  down: { button: BUTTON.DPadDown, axis: AXIS.LeftY, direction: 1 },
  left: { button: BUTTON.DPadLeft, axis: AXIS.LeftX, direction: -1 },
  right: { button: BUTTON.DPadRight, axis: AXIS.LeftX, direction: 1 },
  select: { button: BUTTON.A },
  back: { button: BUTTON.B },
};

function isActionPressed(gamepad, { button, axis, direction }) {
  return (
    isPressed(gamepad, button) ||
    (axis !== undefined &&
      readAxis(gamepad, axis) * direction > STICK_THRESHOLD)
  );
}

const PAGES = {
  match: { className: 'is-matching', viewId: 'menu-match-view' },
  weapons: { className: 'is-arming', viewId: 'menu-loadout-view' },
  help: { className: 'is-help', viewId: 'menu-help-view' },
  about: { className: 'is-about', viewId: 'menu-about-view' },
  setup: { className: 'is-setup', viewId: 'menu-setup-view' },
  buttons: { className: 'is-mapping', viewId: 'menu-buttons-view' },
};

// The start menu and the pause menu, which share the pages for the game, the
// weapons, the controls and the setup. The classes of the overlay say what is
// visible: start-mode or pause-mode, is-results when the pause menu shows how a
// match ended, is-paged and the class of a page while one is open, is-online when
// it is about flying with others, is-duo for two players, and is-previewing while
// the picture of the level is shown.
//
// `sounds` has the methods menuMove, menuChange, menuSelect, menuBack and
// menuLaunch, see audio/sounds.js; `data-sound` names the one of a button.
// onResume is called when the player closes the pause menu or wants another
// match. `room` is the one that the player flies in, if any.
export function createGameMenu(sounds, onResume, room = null) {
  const overlay = document.getElementById('game-menu-overlay');
  const mainView = document.getElementById('menu-main-view');
  const launchButton = document.getElementById('menu-launch');
  const resumeButton = document.getElementById('menu-resume-action');
  const helpButton = document.getElementById('menu-help-action');
  const aboutButton = document.getElementById('menu-about-action');
  const setupButton = document.getElementById('menu-setup-action');
  const buttonsButton = document.getElementById('menu-buttons-action');
  const screenButton = document.getElementById('menu-screen-action');
  const screenNote = document.getElementById('menu-screen-note');
  const pageTitle = document.getElementById('menu-page-title');
  const title = document.getElementById('menu-pause-title');
  const subtitle = document.getElementById('menu-pause-subtitle');
  const inviteNote = document.getElementById('menu-invite-note');
  const warning = document.getElementById('game-menu-warning');
  const gamepadStatus = document.getElementById('menu-gamepad-status');
  const selectKey = document.getElementById('menu-select-key');
  const backKey = document.getElementById('menu-back-key');
  const loadoutPage = createLoadoutPage();
  const matchPage = createMatchPage(loadoutPage.update);
  const roomWatch = HAS_ROOMS ? createRoomWatch(joinOthers) : null;
  const pilotPage = createPilotPage();
  const gamepadSetup = createGamepadSetup(sounds, function (row) {
    // Has the buttons named anew.
    gamepadStatus.textContent = '';
    if (gamepadSetup.isAsking()) nameButtons(null);
    if (isOnTop(PAGES.buttons)) setActive(row || getVisibleItems()[0]);
  });
  const items = overlay.querySelectorAll('.menu-list-item');
  const { classList } = overlay;
  // What the running game was started with.
  let currentConfig = null;
  // The open pages, the one on top last: { page, title, opener }, where `opener`
  // is the button that led there.
  const trail = [];
  let isOpen = false;
  let isLaunching = false;
  const heldPadActions = new Set();
  let unknownSince = 0;

  function getVisibleItems() {
    return Array.from(items).filter(function (item) {
      return item.offsetParent !== null && !item.disabled;
    });
  }

  function setActive(item) {
    for (const other of items) other.classList.toggle('active', other === item);
    loadoutPage.describe(item);
    pilotPage.describe(item);
  }

  function getActive() {
    return getVisibleItems().find(function (item) {
      return item.classList.contains('active');
    });
  }

  function moveActive(step) {
    const visible = getVisibleItems();
    const index = visible.indexOf(getActive());
    const next = visible[(index + step + visible.length) % visible.length];
    setActive(next);
    next.scrollIntoView({ block: 'nearest' });
    if (visible.length > 1) sounds.menuMove();
  }

  function slideIn(view, fromX) {
    animate(
      view,
      [
        { opacity: 0, translate: `${fromX}px` },
        { opacity: 1, translate: 0 },
      ],
      700
    );
  }

  function showChange(item, side) {
    const value = item.querySelector('.setting-value');
    if (value) bump(value, side);
    else press(item);
    sounds.menuChange();
  }

  // Shows the page on top of the trail, or the menu itself.
  function showTop() {
    const top = trail.at(-1);
    for (const page of Object.values(PAGES)) {
      classList.toggle(page.className, top !== undefined && top.page === page);
    }
    classList.toggle('is-paged', top !== undefined);
    classList.toggle(
      'is-previewing',
      trail.some(function ({ page }) {
        return page === PAGES.match;
      })
    );
    pageTitle.textContent = top ? top.title : '';
  }

  function openPage(page, pageName, opener) {
    trail.push({ page: page, title: pageName, opener: opener });
    showTop();
    setActive(getVisibleItems()[0]);
    slideIn(document.getElementById(page.viewId), 18);
  }

  function leavePage() {
    const { page, opener } = trail.pop();
    if (page === PAGES.match) roomWatch?.stop();
    if (page === PAGES.buttons) gamepadSetup.close();
    showTop();
    setActive(opener);
    const top = trail.at(-1);
    slideIn(top ? document.getElementById(top.page.viewId) : mainView, -18);
  }

  function openHelp() {
    openPage(PAGES.help, 'CONTROLS', helpButton);
  }

  function openAbout() {
    openPage(PAGES.about, 'ABOUT', aboutButton);
  }

  function openSetup() {
    openPage(PAGES.setup, 'SETUP', setupButton);
  }

  function openButtons() {
    openPage(PAGES.buttons, 'BUTTONS', buttonsButton);
    gamepadSetup.open();
  }

  function isOnTop(page) {
    return trail.at(-1)?.page === page;
  }

  // Returns the text to scroll on the open page, or null.
  function getLongText() {
    if (trail.length === 0) return null;
    const view = document.getElementById(trail.at(-1).page.viewId);
    const text = view.querySelector('.help-scroll-area:not(.is-list)');
    return text && text.offsetParent ? text : null;
  }

  function openLoadout(player, button) {
    loadoutPage.open(player);
    const isDuo = classList.contains('is-duo');
    const side = isDuo ? ['LEFT: ', 'RIGHT: '][player] : '';
    openPage(PAGES.weapons, side + 'WEAPONS', button);
  }

  // The page of a new game, for one or two at this computer or one online.
  function openMatch(pageName, players, isOnline, button) {
    classList.toggle('is-online', isOnline);
    classList.toggle('is-duo', players === 2);
    matchPage.join(null);
    matchPage.setCrew(players, isOnline);
    launchButton.disabled = false;
    launchButton.textContent = 'START';
    openPage(PAGES.match, pageName, button);
    if (isOnline && !currentConfig) roomWatch.start(false);
  }

  // Whoever comes to others flies in their game.
  function joinOthers(game, isFull) {
    const wasActive = getActive();
    matchPage.join(game);
    launchButton.disabled = isFull;
    launchButton.textContent = game ? 'JOIN' : 'START';
    // The active row may be one that can't be changed any more.
    if (!getVisibleItems().includes(wasActive)) setActive(getVisibleItems()[0]);
  }

  function launch(config) {
    if (isLaunching) return;
    isLaunching = true;
    roomWatch?.stop();
    if (!config.room) rememberGame(config);
    classList.add('is-launching');
    setTimeout(function () {
      startGame(config);
    }, LAUNCH_MS);
  }

  function launchMatch() {
    const setup = matchPage.getSetup();
    if (room && room.isOpen) {
      room.move(setup);
      onResume();
      return;
    }
    const isOnline = classList.contains('is-online');
    const address = room ? currentConfig.room : FAMILY_ROOM;
    launch(Object.assign(setup, { room: isOnline ? address : null }));
  }

  // Browsers only let a page copy something after a key or a click, but not after
  // a button on a gamepad.
  async function invite() {
    const link = getInviteLink(currentConfig);
    try {
      await navigator.clipboard.writeText(link);
      inviteNote.textContent = 'copied, now send it';
      inviteNote.classList.remove('is-link');
    } catch {
      inviteNote.textContent = link;
      inviteNote.classList.add('is-link');
    }
  }

  function showScreenState() {
    screenNote.textContent = isFullscreen() ? 'on' : 'off';
  }

  function switchScreen() {
    toggleFullscreen().catch(function () {
      screenNote.textContent = 'press F';
    });
  }

  function goBack() {
    if (isSigningIn()) leaveGame();
    else if (gamepadSetup.cancel()) return;
    else if (trail.length > 0) leavePage();
    else if (currentConfig && !classList.contains('is-results')) onResume();
  }

  // Returns the field that a player types a name into at the moment, or null.
  function getOpenField() {
    const field = document.activeElement;
    return field?.matches('.name-row input') ? field : null;
  }

  function handleAction(action) {
    const field = getOpenField();
    if (field) {
      field.blur();
      if (action === 'back' || action === 'select') return;
    }
    if (action === 'back') {
      sounds.menuBack();
      goBack();
      return;
    }
    if (isSigningIn()) return;
    const step = { up: -1, down: 1 }[action] || 0;
    const shift = { left: -1, right: 1 }[action] || 0;
    const longText = getLongText();
    if (step && longText) {
      longText.scrollBy({ top: step * HELP_SCROLL, behavior: 'smooth' });
    } else if (step) moveActive(step);
    else if (shift && classList.contains('is-matching')) {
      if (matchPage.adjust(getActive(), shift)) showChange(getActive(), shift);
    } else if (shift && isOnTop(PAGES.setup)) {
      if (pilotPage.adjust(getActive(), shift)) showChange(getActive(), shift);
    } else if (action === 'select') getActive().click();
  }

  function nameButtons(gamepad) {
    const { select, back } = PAD_ACTIONS;
    labelButtons(overlay, gamepad);
    selectKey.textContent = gamepad
      ? getButtonName(gamepad, select.button)
      : 'Enter';
    backKey.textContent = gamepad ? getButtonName(gamepad, back.button) : 'Esc';
  }

  function holdPadActions() {
    for (const action in PAD_ACTIONS) heldPadActions.add(action);
  }

  // An unknown gamepad may not be able to move in the menu, so it leads to its
  // setup when one of its buttons is held.
  function watchUnknown(gamepad, now) {
    if (!isPressing(gamepad) || isSigningIn() || isLaunching) {
      unknownSince = now;
    } else if (now - unknownSince > SETUP_HOLD_MS) {
      if (!isOnTop(PAGES.buttons)) openButtons();
      gamepadSetup.askForAll(gamepad.index);
      unknownSince = now;
    }
  }

  // Runs while the menu is open. What was already held when it opened, such as
  // the fire button, has to be released first.
  function pollGamepad(now) {
    if (!isOpen) return;
    requestAnimationFrame(pollGamepad);
    if (gamepadSetup.isAsking()) {
      gamepadSetup.update(now);
      holdPadActions();
      return;
    }
    const gamepad = getConnectedGamepad();
    const isKnown = gamepad !== null && hasStandardMapping(gamepad);
    const isDoubtful =
      gamepad !== null && (!isKnown || gamepad.isGuess === true);
    const status = describeGamepad();
    if (gamepadStatus.textContent !== status) {
      gamepadStatus.textContent = status;
      gamepadStatus.classList.toggle('is-unknown', isDoubtful);
      gamepadStatus.classList.toggle('is-ready', status === GAMEPAD_READY);
      nameButtons(gamepad);
    }
    if (isKnown) {
      for (const action in PAD_ACTIONS) {
        if (!isActionPressed(gamepad, PAD_ACTIONS[action])) {
          heldPadActions.delete(action);
        } else if (!heldPadActions.has(action)) {
          heldPadActions.add(action);
          handleAction(action);
        }
      }
    }
    if (isDoubtful) watchUnknown(gamepad, now);
  }

  function open(mode, config) {
    trail.length = 0;
    showTop();
    classList.add(mode);
    classList.toggle('is-online', config.room !== null);
    classList.toggle('is-duo', config.players === 2);
    matchPage.set(config);
    warning.textContent = config.warnings.join(' ');
    setActive(getVisibleItems()[0]);
    if (isOpen) return;
    isOpen = true;
    holdPadActions();
    unknownSince = performance.now();
    pollGamepad(unknownSince);
  }

  function close() {
    isOpen = false;
    classList.remove('pause-mode');
  }

  function onClick(id, handler) {
    document.getElementById(id).addEventListener('click', handler);
  }
  onClick('menu-solo-action', function (event) {
    openMatch('1 PLAYER', 1, false, event.currentTarget);
  });
  onClick('menu-duo-action', function (event) {
    openMatch('2 PLAYERS', 2, false, event.currentTarget);
  });
  if (HAS_ROOMS) {
    onClick('menu-online-action', function (event) {
      openMatch('ONLINE', 1, true, event.currentTarget);
    });
  }
  onClick('menu-level-action', function (event) {
    const { players } = currentConfig;
    openMatch('CHANGE LEVEL', players, room !== null, event.currentTarget);
  });
  onClick('menu-launch', launchMatch);
  onClick('menu-pilot', function () {
    roomWatch.start(true);
  });
  onClick('menu-resume-action', onResume);
  onClick('menu-restart-action', function () {
    launch(currentConfig);
  });
  onClick('menu-invite-action', invite);
  onClick('menu-leave-action', leaveGame);
  onClick('menu-help-action', openHelp);
  onClick('menu-about-action', openAbout);
  onClick('menu-setup-action', openSetup);
  onClick('menu-buttons-action', openButtons);
  document.getElementById('menu-version').textContent = buildInfo.version;
  onClick('menu-screen-action', switchScreen);
  screenButton.hidden = !canBeFullscreen();
  showScreenState();
  watchFullscreen(showScreenState);
  for (const button of overlay.querySelectorAll('.menu-loadout-action')) {
    button.addEventListener('click', function () {
      openLoadout(Number(button.dataset.player), button);
    });
  }
  onClick('menu-back', goBack);
  for (const item of items) {
    item.addEventListener('mouseenter', function () {
      if (item.disabled || item === getActive()) return;
      setActive(item);
      sounds.menuMove();
    });
  }

  // Before the button does its work, which may disable it.
  overlay.addEventListener(
    'click',
    function (event) {
      const item = event.target.closest('.menu-list-item');
      if (!item) return;
      const { sound = 'menuSelect' } = item.dataset;
      if (sound === 'menuChange') {
        showChange(item, event.target.closest('.setting-previous') ? -1 : 1);
        return;
      }
      press(item);
      sounds[sound]();
    },
    true
  );

  // Captures the keys before the flight controls see them.
  document.addEventListener(
    'keydown',
    function (event) {
      const action = KEY_ACTIONS[event.code];
      if (!isOpen || !action || event.altKey || event.repeat) return;
      if (isSigningIn() && action !== 'back') return;
      if (getOpenField() && ['left', 'right'].includes(action)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      handleAction(action);
    },
    true
  );

  return {
    showStartMenu: function (config) {
      document.body.classList.add('is-start-screen');
      open('start-mode', config);
      if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) {
        warning.textContent = 'You need a keyboard or a gamepad to fly.';
      }
      playMenuFilm().catch(console.error);
    },
    showPauseMenu: function (config, isHelp) {
      currentConfig = config;
      classList.remove('is-results');
      title.textContent = room ? 'ONLINE' : 'PAUSED';
      subtitle.textContent = room ? 'THE OTHERS FLY ON' : 'THE GAME WAITS';
      resumeButton.textContent = 'RESUME';
      open('pause-mode', config);
      if (isHelp) openHelp();
    },
    showResults: function (config, match) {
      currentConfig = config;
      classList.add('is-results');
      title.textContent = drawMatchResults(match);
      subtitle.textContent = match.hasBases
        ? 'RESULTS OF THE BASES'
        : 'DOGFIGHT RESULTS';
      resumeButton.textContent = room ? 'FLY ON' : 'PLAY AGAIN';
      // The ships of the computer take other weapons for the next match.
      config.luck = drawLuck();
      open('pause-mode', config);
    },
    setSubtitle: function (text) {
      if (subtitle.textContent !== text) subtitle.textContent = text;
    },
    close: close,
    goBack: goBack,
  };
}
