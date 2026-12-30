import { getPilotName, visitRoom } from './family-code.js';
import { FAMILY_ROOM } from './game-config.js';
import { countPlayerSeats, getSeatLiveries } from './game/teams.js';
import { addElement } from './ui.js';

const LOOK_INTERVAL_MS = 4000;

// The part of the game page that tells who flies online at the moment.
// onNews(game, isFull) is called with every look: the
// { levelId, mode, rivals } that they fly, or null if nobody is there.
export function createRoomWatch(onNews) {
  const note = document.getElementById('menu-room-note');
  const pilots = document.getElementById('menu-room-pilots');
  const pilotName = document.getElementById('menu-pilot-name');
  let timer = 0;
  // Counts up whenever the watch begins or ends, so that a late answer to an
  // earlier look is left out.
  let watch = 0;

  function show({ level, mode, rivals, players }) {
    const count = players.length;
    const game = { levelId: level, mode, rivals };
    const isFull = count === countPlayerSeats(game);
    if (count === 0) {
      note.textContent = 'Nobody is here yet. You pick the level.';
    } else if (isFull) note.textContent = 'All seats are taken.';
    else note.textContent = 'Flying at the moment:';
    pilots.replaceChildren();
    const liveries = getSeatLiveries(game);
    for (const { seat, name } of players) {
      const livery = liveries[seat];
      const pilot = addElement(pilots, 'room-pilot', name || livery.name);
      pilot.style.color = livery.ink;
    }
    onNews(count === 0 ? null : game, isFull);
  }

  async function look(isRenaming) {
    if (document.hidden) {
      timer = setTimeout(look, LOOK_INTERVAL_MS, isRenaming);
      return;
    }
    const current = watch;
    try {
      const news = await visitRoom(FAMILY_ROOM, isRenaming);
      if (current === watch) show(news);
    } catch {
      if (current === watch) note.textContent = 'The server does not answer.';
    }
    if (current !== watch) return;
    pilotName.textContent = getPilotName() || '–';
    timer = setTimeout(look, LOOK_INTERVAL_MS, false);
  }

  function stop() {
    watch++;
    clearTimeout(timer);
  }

  function start(isRenaming) {
    stop();
    note.textContent = 'Looking who is here ...';
    pilots.replaceChildren();
    look(isRenaming);
  }

  return { start, stop };
}
