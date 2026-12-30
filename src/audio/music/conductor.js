import { MOODS, PHRASE, THEME } from './material.js';
import { SCENES, STATEMENTS } from './scenes.js';

// The situations from quiet to urgent.
const ORDER = ['title', 'calm', 'cruise', 'hunt', 'fight', 'tight'];
const [TITLE, CALM, CRUISE, HUNT, FIGHT, TIGHT] = ORDER.keys();
// Bars of a take, the last of which is a breath.
const BARS = 2 * PHRASE;
// Only here the music calms down or changes its mood, so that it ends its
// sentences. It gets more urgent at any bar.
const SENTENCE = 4;
// Layers that play on when a take ends in the middle of a scene.
const KEPT = 2;
// After so many bars of calm it keeps silent for a while.
const CALM_BARS = 32;
const REST_BARS = 12;
// The theme stays rare: so many bars lie between two of them, fewer when a hunt
// begins, and none before the great moments of a match.
const THEME_PAUSE = 24;
const HUNT_THEME_PAUSE = 10;
// The start menu introduces it: in the third bar and in every phrase.
const TITLE_THEME = { pause: 7, bar: 2 };
const DARK_TEMPO = -6;
const RAIN_TEMPO = 5;
const FINALE_TEMPO = 8;

// Where a situation begins, and where it is over again.
const FAST = { enter: 0.42, leave: 0.28 };
const THREAT = { enter: 0.3, leave: 0.15 };
const COMPANY = { enter: 0.22, leave: 0.1 };
const COMBAT = { enter: 0.55, leave: 0.3 };
const DESPAIR = { enter: 0.72, leave: 0.45 };

function isPast(value, bounds, isInside) {
  return value >= (isInside ? bounds.leave : bounds.enter);
}

// `current` is the scene that plays, a place in ORDER.
function chooseScene(state, current) {
  const { pace, heat, dread, isFinale, isOver, isTitle } = state;
  if (isTitle) return TITLE;
  if (isOver) return CALM;
  if (isPast(heat, COMBAT, current >= FIGHT)) {
    const isTight = isFinale || isPast(dread, DESPAIR, current === TIGHT);
    return isTight ? TIGHT : FIGHT;
  }
  const isHunted =
    isPast(dread, THREAT, current >= HUNT) ||
    isPast(heat, COMPANY, current >= HUNT);
  if (isHunted || isFinale) return HUNT;
  return isPast(pace, FAST, current >= CRUISE) ? CRUISE : CALM;
}

// Decides bar by bar what the music does. The returned function takes the
// situation, { mood (a key of MOODS), pace, heat, dread, rain (0..1), isFinale,
// isOver, isTitle (the start menu) }, and returns the plan of the next bar,
// valid until the next call:
//
// layers      those that play, see scenes.js; none in a rest
// mood        from MOODS
// phrase      the part of the mood that is played, with chords and melody
// bar         0..7 in the phrase
// round       counts the takes, so that each is played with other figures
// tempo
// theme       how the theme is played in this bar, or null: { voices, slowness }
//             (see STATEMENTS), and `themeBar` counts from its beginning
// isEntry     a take begins that has drums
// isRising    the end of an urgent take is near
// isBreath    the last bar of a take
export function createConductor() {
  const takesPlayed = ORDER.map(function () {
    return 0;
  });
  let current = CALM;
  let bar = -1;
  let grown = 0;
  let calmBars = 0;
  let isResting = false;
  let mood = null;
  let take = null;
  let round = 0;
  let barsSinceTheme = THEME_PAUSE;
  let wasFinale = false;
  let wasOver = false;
  const plan = {
    layers: [],
    mood: null,
    phrase: null,
    bar: 0,
    round: 0,
    tempo: 0,
    theme: null,
    themeBar: 0,
    isEntry: false,
    isRising: false,
    isBreath: false,
  };

  function startTake(layers) {
    const { takes } = SCENES[ORDER[current]];
    take = takes[takesPlayed[current] % takes.length];
    takesPlayed[current]++;
    round++;
    bar = 0;
    grown = layers;
  }

  // How many layers the situation asks for.
  function getLimit({ pace, heat, dread }) {
    const share = {
      title: 1,
      calm: 1,
      cruise: 0.4 + 0.75 * pace,
      hunt: 0.5 + Math.max(dread, heat),
      fight: 0.35 + 0.8 * heat,
      tight: 1,
    }[ORDER[current]];
    return Math.min(1, share) * take.layers.length;
  }

  function rest() {
    calmBars = current === CALM ? calmBars + 1 : 0;
    if (calmBars > CALM_BARS + REST_BARS) calmBars = 0;
    const wasResting = isResting;
    isResting = calmBars > CALM_BARS;
    if (wasResting && !isResting && current === CALM) {
      startTake(SCENES.calm.entry);
    }
  }

  // The name of the statement that begins in this bar, or null.
  function callTheme({ isFinale, isOver }, isNewHunt) {
    const isGreat = (isFinale && !wasFinale) || (isOver && !wasOver);
    wasFinale = isFinale;
    wasOver = isOver;
    if (isGreat) return 'full';
    if (plan.theme || isResting) return null;
    if (isNewHunt && barsSinceTheme >= HUNT_THEME_PAUSE) return 'hunt';
    const { pause, bar: place } =
      current === TITLE
        ? TITLE_THEME
        : { pause: THEME_PAUSE, bar: PHRASE - THEME.chords.length };
    if (bar % PHRASE !== place || barsSinceTheme < pause) return null;
    return ORDER[current];
  }

  function followTheme(name) {
    barsSinceTheme++;
    plan.themeBar++;
    if (
      plan.theme &&
      plan.themeBar >= THEME.chords.length * plan.theme.slowness
    ) {
      plan.theme = null;
    }
    if (!STATEMENTS[name]) return;
    plan.theme = STATEMENTS[name];
    plan.themeBar = 0;
    barsSinceTheme = 0;
  }

  return function (state) {
    bar++;
    const isSentence = bar % SENTENCE === 0;
    const wanted = chooseScene(state, current);
    const isNewHunt = wanted === HUNT && current < HUNT;
    if (!take || wanted > current || (wanted < current && isSentence)) {
      current = wanted;
      startTake(SCENES[ORDER[current]].entry);
    } else if (bar === BARS) startTake(KEPT);
    else if (bar % SCENES[ORDER[current]].barsPerLayer === 0) {
      const limit = getLimit(state);
      if (grown + 1 <= limit) grown++;
      else if (grown > Math.max(1, limit)) grown--;
    }
    if (!mood || isSentence) mood = MOODS[state.mood];
    rest();
    followTheme(callTheme(state, isNewHunt));

    const scene = SCENES[ORDER[current]];
    plan.layers = isResting ? [] : take.layers.slice(0, grown);
    plan.mood = mood;
    plan.phrase = mood[take.harmony];
    plan.bar = bar % PHRASE;
    plan.round = round;
    plan.isRising = bar === BARS - 3 && current >= HUNT;
    plan.isBreath = bar === BARS - 1;
    plan.isEntry =
      bar === 0 &&
      plan.layers.some(function ({ part }) {
        return part === 'drums';
      });
    plan.tempo =
      scene.tempo +
      (mood.isDark ? DARK_TEMPO : 0) +
      RAIN_TEMPO * state.rain +
      (state.isFinale ? FINALE_TEMPO : 0);
    return plan;
  };
}
