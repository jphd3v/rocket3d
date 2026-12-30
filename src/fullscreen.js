// The game goes on the full screen together with its outer page (see shell.js),
// so that the next level is on it as well.
const page = window.parent.document;
let isLeavingByChoice = false;

// Not on an iPhone, for example.
export function canBeFullscreen() {
  return page.fullscreenEnabled === true;
}

export function isFullscreen() {
  return page.fullscreenElement !== null;
}

// Fails when the browser wants a key or a click for it: a button on a gamepad
// may not be enough.
export async function toggleFullscreen() {
  isLeavingByChoice = isFullscreen();
  if (isLeavingByChoice) await page.exitFullscreen();
  else await page.documentElement.requestFullscreen();
}

// The key for it works everywhere: in the menus, in flight and while a level loads.
export function watchFullscreenKey() {
  document.addEventListener('keydown', function (event) {
    if (event.code !== 'KeyF' || event.repeat) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.matches('input') || !canBeFullscreen()) return;
    toggleFullscreen().catch(console.warn);
  });
}

// Calls onChange(hasEscaped) when the full screen begins or ends. The player has
// escaped from it with the Esc key, which belongs to the browser then: the game
// doesn't hear it.
export function watchFullscreen(onChange) {
  function handleChange() {
    onChange(!isFullscreen() && !isLeavingByChoice);
  }
  page.addEventListener('fullscreenchange', handleChange);
  // The outer page outlives this one.
  window.addEventListener('pagehide', function () {
    page.removeEventListener('fullscreenchange', handleChange);
  });
}
