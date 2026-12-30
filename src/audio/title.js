import { createMixer } from './mixer.js';
import {
  createMusic,
  isMusicWanted,
  makeInstruments,
  TITLE_SITUATION,
  wantMusic,
} from './music/index.js';
import { createSignals } from './sounds.js';
import { keepAwake } from './wake.js';

const MUSIC_WRITE_MS = 100;
const MUSIC_TOGGLE = 'KeyM';

function isNever() {
  return false;
}

// The music of the start menu and the sounds of its buttons, which are the
// methods, see sounds.js.
export function createTitleAudio() {
  const context = new AudioContext();
  const mixer = createMixer(context, 0, isNever);
  const signals = createSignals(mixer);
  let music = null;

  // The music waits for the instruments and for the press that allows sound.
  makeInstruments().then(function (instruments) {
    music = createMusic(context, mixer.music, instruments);
    music.follow(TITLE_SITUATION);
    mixer.setMusicAudible(isMusicWanted());
  });
  setInterval(function () {
    if (music && context.state === 'running') music.write();
  }, MUSIC_WRITE_MS);

  keepAwake(context, function () {
    return !document.hidden;
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) context.suspend();
    else context.resume();
  });
  document.addEventListener('keydown', function ({ code, target }) {
    if (code !== MUSIC_TOGGLE || target.matches('input')) return;
    wantMusic(!isMusicWanted());
    mixer.setMusicAudible(isMusicWanted());
  });

  return Object.assign({}, signals, {
    menuLaunch: function () {
      mixer.setMusicAudible(false);
      signals.menuLaunch();
    },
  });
}
