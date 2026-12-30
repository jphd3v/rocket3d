import { watchFullscreen } from '../fullscreen.js';
import { createGameMenu } from '../game-menu.js';

// The three ways to pause: a plain pause, the menu and the help page. The game
// also stands still for the results of a match, until the player calls for
// another; only in a room it always goes on. A window in the background keeps
// running, but silently.
//
// options: gameConfig, audioSystem, room (or null), onPlayAgain(), onResume()
// (called whenever the game goes on)
export function createPause(options) {
  const { gameConfig, audioSystem, room } = options;
  const menu = createGameMenu(audioSystem, resume, room);
  const banner = document.getElementById('pause-text');
  // 'pause', 'menu', 'help', 'results', or null while the game runs.
  let mode = null;
  let hasEscaped = false;

  function show(nextMode) {
    if (!mode) {
      audioSystem.pause();
      audioSystem.hush();
    }
    mode = nextMode;
    banner.hidden = mode !== 'pause';
    if (mode === 'pause') menu.close();
    else menu.showPauseMenu(gameConfig, mode === 'help');
  }

  function resume() {
    if (!mode) return;
    if (mode === 'results') options.onPlayAgain();
    options.onResume();
    mode = null;
    banner.hidden = true;
    menu.close();
    audioSystem.unpause();
  }

  // The Esc key opens the menu, also when the browser has used it to leave the
  // full screen.
  watchFullscreen(function (isEscape) {
    hasEscaped = isEscape;
  });
  window.addEventListener('blur', audioSystem.suspend);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) audioSystem.suspend();
  });
  window.addEventListener('focus', audioSystem.resume);

  return {
    isPaused: function () {
      return mode !== null;
    },
    showResults: function (match) {
      audioSystem.hush(true);
      mode = 'results';
      menu.showResults(gameConfig, match);
    },
    // Tells below the results when the next match begins, `text` as on the clock.
    showBreak: function (text) {
      if (mode === 'results') menu.setSubtitle(text);
    },
    // The next match begins.
    leaveResults: function () {
      if (mode === 'results') resume();
    },
    handleInputs: function (inputs) {
      const wantsMenu = inputs.toggleMenu || (hasEscaped && !mode);
      hasEscaped = false;
      if (mode === 'results') return;
      if (wantsMenu) {
        if (mode === 'menu') menu.goBack();
        else show('menu');
      }
      if (inputs.toggleHelp) {
        if (mode === 'help') resume();
        else show('help');
      }
      if (inputs.togglePause) {
        if (mode) resume();
        // Nothing stands still in a room, so there it is not called a pause.
        else show(room ? 'menu' : 'pause');
      }
    },
  };
}
