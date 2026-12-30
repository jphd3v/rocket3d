// The punch behind a hit: a trauma value that shakes the view, short freezes
// and slow motion, and the inverted "impact frame" of hand-drawn animation.
const TRAUMA_FADE = 1.5;
const IMPACT_FRAME_SECONDS = 0.07;
const IMPACT_FRAME_PAUSE = 0.9;

export function createImpact() {
  const impact = { trauma: 0, frame: 0 };
  let freeze = 0;
  let slowLeft = 0;
  let sinceFrame = IMPACT_FRAME_PAUSE;
  let shakeTime = 0;

  impact.shake = function (amount) {
    impact.trauma = Math.min(1, impact.trauma + amount);
  };

  // strength 0..1: a scrape is about 0.2, a missile next to the ship 0.7.
  impact.hit = function (strength) {
    impact.shake(0.25 + strength * 0.6);
    freeze = Math.max(freeze, 0.015 + strength * 0.065);
  };

  impact.finish = function () {
    impact.shake(1);
    freeze = Math.max(freeze, 0.11);
    slowLeft = 0.45;
    // Rate limited, so that rapid kills never strobe.
    if (sinceFrame >= IMPACT_FRAME_PAUSE) sinceFrame = 0;
  };

  // Turns real seconds into game seconds.
  impact.advance = function (seconds) {
    sinceFrame += seconds;
    impact.frame = sinceFrame < IMPACT_FRAME_SECONDS ? 1 : 0;
    impact.trauma = Math.max(0, impact.trauma - seconds * TRAUMA_FADE);
    shakeTime += seconds;
    if (freeze > 0) {
      freeze -= seconds;
      return 0;
    }
    if (slowLeft > 0) {
      slowLeft -= seconds;
      return seconds * 0.35;
    }
    return seconds;
  };

  function wobble(seed) {
    return (
      Math.sin(shakeTime * 61 + seed * 17) * 0.6 +
      Math.sin(shakeTime * 97 + seed * 41) * 0.4
    );
  }

  impact.applyTo = function (camera) {
    const amount = impact.trauma * impact.trauma;
    if (amount < 0.0005) return;
    camera.rotateX(wobble(1) * amount * 0.045);
    camera.rotateY(wobble(2) * amount * 0.045);
    camera.rotateZ(wobble(3) * amount * 0.07);
  };

  return impact;
}
