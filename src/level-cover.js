import { getCoverUrl } from './levels/index.js';

const FADE_MS = 260;

// The picture of a level beside the menu. Returns show(level).
export function createLevelCover() {
  const cover = document.getElementById('level-cover');
  let shownLevel = null;

  // Fades to the picture, once that has loaded.
  return async function (level) {
    if (level === shownLevel) return;
    shownLevel = level;
    const picture = new Image();
    picture.src = getCoverUrl(level);
    await picture.decode();
    if (level !== shownLevel) return;
    cover.append(picture);
    await picture.animate([{ opacity: 0 }, { opacity: 1 }], FADE_MS).finished;
    // A later picture may have finished first and taken this one away.
    if (!picture.isConnected) return;
    while (cover.firstChild !== picture) cover.firstChild.remove();
  };
}
