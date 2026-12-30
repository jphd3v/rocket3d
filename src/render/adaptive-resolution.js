const CHECK_MS = 1000;
// Screens of 60 Hz show anything below as stutter.
const SLOW_FPS = 48;
const FAST_FPS = 56;
const SLOW_CHECKS = 2;
const FAST_CHECKS = 6;
// A sharper picture that turned out too slow waits longer for its next try.
const MAX_FAST_CHECKS = 96;
const MIN_SCALE = 0.625;
const SCALE_STEP = 0.125;
// By how much fewer pixels have to raise the frame rate to be worth it. They are
// no help when the processor is what holds up the frames.
const MIN_GAIN = 1.04;
const USELESS_PAUSE_CHECKS = 45;

// Lowers the render resolution on slow computers and raises it again when there
// is headroom. Resizing the drawing buffer stutters, so it takes several checks
// in a row that agree. Returns a function to call once per frame.
export function createAdaptiveResolution(renderer) {
  let frames = 0;
  let checkTime = performance.now();
  let slowChecks = 0;
  let fastChecks = 0;
  let neededFastChecks = FAST_CHECKS;
  // The frame rate before the last step down, until it is clear what that did.
  let fpsBefore = 0;
  let wasRaised = false;
  let pauseChecks = 0;

  function setScale(scale) {
    slowChecks = 0;
    fastChecks = 0;
    renderer.setPixelRatio(scale);
  }

  function lower(fps) {
    const scale = renderer.getPixelRatio();
    if (fpsBefore > 0 && fps < fpsBefore * MIN_GAIN) {
      fpsBefore = 0;
      pauseChecks = USELESS_PAUSE_CHECKS;
      setScale(Math.min(1, scale + SCALE_STEP));
      return;
    }
    if (scale <= MIN_SCALE) return;
    if (wasRaised) {
      neededFastChecks = Math.min(MAX_FAST_CHECKS, neededFastChecks * 2);
    }
    wasRaised = false;
    fpsBefore = fps;
    setScale(Math.max(MIN_SCALE, scale - SCALE_STEP));
  }

  function raise() {
    const scale = renderer.getPixelRatio();
    if (scale >= 1) return;
    wasRaised = true;
    setScale(Math.min(1, scale + SCALE_STEP));
  }

  return function (currentTime) {
    frames++;
    const elapsed = currentTime - checkTime;
    if (elapsed <= CHECK_MS) return;
    const fps = (frames * 1000) / elapsed;
    frames = 0;
    checkTime = currentTime;
    // The game stood still, in a pause or a hidden window.
    if (elapsed > 2 * CHECK_MS) return;
    if (pauseChecks > 0) {
      pauseChecks--;
      return;
    }

    const isSlow = fps < SLOW_FPS;
    slowChecks = isSlow ? slowChecks + 1 : 0;
    fastChecks = fps > FAST_FPS ? fastChecks + 1 : 0;
    if (!isSlow) fpsBefore = 0;
    if (slowChecks >= SLOW_CHECKS) lower(fps);
    else if (fastChecks >= neededFastChecks) raise();
  };
}
