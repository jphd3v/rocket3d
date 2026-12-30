import {
  changeFlight,
  getPilotSettings,
  toggleNose,
} from './pilot-settings.js';

// The rows of the setup page about how each player likes to fly.
export function createPilotPage() {
  const note = document.getElementById('setup-flight-note');
  const rows = Array.from(document.querySelectorAll('.pilot-row'));

  function show() {
    for (const row of rows) {
      const { player, setting } = row.dataset;
      const { flight, pushesUp } = getPilotSettings(Number(player));
      const nose = pushesUp ? 'PUSH FORWARD' : 'PULL BACK';
      const value = row.querySelector('.setting-value');
      value.textContent = setting === 'flight' ? flight.label : nose;
    }
  }

  // Tells about the flight of the player whose row `item` is, if it is one.
  function describe(item) {
    if (!rows.includes(item)) return;
    const { flight } = getPilotSettings(Number(item.dataset.player));
    note.textContent = flight.note;
  }

  // Returns whether `item` is one of these rows.
  function adjust(item, step) {
    if (!rows.includes(item)) return false;
    const player = Number(item.dataset.player);
    if (item.dataset.setting === 'flight') changeFlight(player, step);
    else toggleNose(player);
    show();
    describe(item);
    return true;
  }

  for (const row of rows) {
    row.addEventListener('click', function (event) {
      adjust(row, event.target.closest('.setting-previous') ? -1 : 1);
    });
  }
  show();

  return { adjust: adjust, describe: describe };
}
