import { labelButtons } from './controls.js';
import { MODE_TEXTS } from './game/mode-texts.js';
import { getConnectedGamepad } from './gamepad.js';
import { getCoverUrl } from './levels/index.js';
import { storage } from './storage.js';

const SEGMENT_COUNT = 24;
const CONTROLS_SEEN_KEY = 'rocket3d.seenPilotBriefing.v1';

// Ends the game with a message, on top of everything else.
export function showFailure(message) {
  const screen = document.getElementById('loading-screen');
  screen.classList.add('is-broken');
  screen.style.display = '';
  document.getElementById('loading-warning').textContent = message;
  document.getElementById('loading-back').hidden = false;
}

export function createLoadingScreen() {
  const screen = document.getElementById('loading-screen');
  const backdrop = screen.querySelector('.loading-tease');
  const fill = document.getElementById('progress-fill');
  const text = document.getElementById('progress-text');
  const details = document.getElementById('loading-details');
  const levelLabel = document.getElementById('loading-level');
  const warning = document.getElementById('loading-warning');
  const controls = document.getElementById('loading-controls');
  const segments = [];
  // Hidden until here, so that it doesn't flash up before the start menu.
  screen.querySelector('.loading-content').hidden = false;

  for (let i = 0; i < SEGMENT_COUNT; i++) {
    const segment = document.createElement('span');
    segment.className = 'progress-segment';
    fill.appendChild(segment);
    segments.push(segment);
  }

  return {
    // Tells what the mode is about, and on the first flight how to fly.
    setMode: function (mode) {
      const { title, hint } = MODE_TEXTS[mode];
      document.getElementById('loading-mode').textContent = title;
      document.getElementById('loading-hint').textContent = hint;
      controls.hidden = storage.read(CONTROLS_SEEN_KEY) !== null;
      labelButtons(controls, getConnectedGamepad());
      storage.write(CONTROLS_SEEN_KEY, 'true');
    },
    setLevel: function (level) {
      backdrop.style.backgroundImage = 'url(' + getCoverUrl(level) + ')';
      levelLabel.textContent = level.name;
    },
    setWarning: function (message) {
      warning.textContent = message;
    },
    // progress runs from 0 to 1.
    setProgress: function (progress, message) {
      const active = Math.round(progress * SEGMENT_COUNT);
      for (let i = 0; i < SEGMENT_COUNT; i++) {
        segments[i].classList.toggle('is-active', i < active);
      }
      text.textContent = Math.floor(progress * 100) + '%';
      details.textContent = message;
    },
    hide: function () {
      screen.style.display = 'none';
    },
  };
}
