import { getKeyName, getPadName } from '../controls.js';
import { addElement } from '../ui.js';
import { createWeaponCard } from '../weapon-card.js';

const LOW_HULL = 70;
const CRITICAL_HULL = 30;

// A label, a bar and the number of what is left. Returns { row, fill, number }.
function addMeter(parent, className, label) {
  const row = addElement(parent, 'meter ' + className);
  addElement(row, 'meter-label', label);
  const fill = addElement(addElement(row, 'meter-bar'), 'meter-fill');
  return { row: row, fill: fill, number: addElement(row, 'meter-number') };
}

// The instruments over one picture: hull, turbo and weapons of a ship, a note
// for its pilot, and the canvas for the crosshair. The pictures stand side by
// side, see render/pipeline.js.
export function createViewPanel(ship, index, count) {
  const panel = addElement(document.getElementById('views'), 'view');
  panel.style.left = (index / count) * 100 + '%';
  panel.style.width = 100 / count + '%';
  const canvas = document.createElement('canvas');
  panel.appendChild(canvas);
  const meters = addElement(panel, 'meters');
  const hull = addMeter(meters, 'is-hull', 'Hull');
  const turbo = addMeter(meters, 'is-turbo', 'Turbo');
  const note = addElement(panel, 'view-note');
  const weaponCard = createWeaponCard(addElement(panel, 'weapon-card'));
  let shownHealth = -1;
  // The id of the gamepad whose buttons are shown, or null for the keyboard, and its
  // layout, which the player can change in a pause.
  let shownPad;
  let shownLayout;

  function updateHull() {
    const health = Math.ceil(ship.physics.state.health);
    if (health === shownHealth) return;
    shownHealth = health;
    hull.number.textContent = health;
    hull.fill.style.transform = 'scaleX(' + health / 100 + ')';
    hull.row.classList.toggle(
      'is-low',
      health <= LOW_HULL && health > CRITICAL_HULL
    );
    hull.row.classList.toggle('is-critical', health <= CRITICAL_HULL);
  }

  return {
    canvas: canvas,
    // An empty text hides the note.
    setNote: function (text) {
      if (note.textContent !== text) note.textContent = text;
    },
    // Names the buttons of a gamepad or, with null, the keys.
    showControls: function (gamepad) {
      const id = gamepad ? gamepad.id : null;
      const layout = gamepad ? gamepad.layout : null;
      if (id === shownPad && layout === shownLayout) return;
      shownPad = id;
      shownLayout = layout;
      function nameOf(action) {
        return gamepad ? getPadName(action, gamepad) : getKeyName(action);
      }
      weaponCard.setKeys({
        fire: nameOf('fire'),
        special: nameOf('fireSpecial'),
        next: nameOf('nextSpecial'),
        swap: nameOf('swapSpecial'),
        flares: nameOf('flares'),
        drill: nameOf('drill'),
        foam: nameOf('foam'),
      });
    },
    // Once per frame. `isHunted` tells whether a missile follows the ship.
    update: function (currentTime, isHunted) {
      const { reserve, isRefused } = ship.turbo;
      updateHull();
      turbo.fill.style.transform = 'scaleX(' + reserve.toFixed(3) + ')';
      turbo.row.classList.toggle('is-refused', isRefused);
      weaponCard.update(
        ship.weapons.uiState,
        currentTime,
        ship.isAtPad,
        isHunted
      );
    },
  };
}
