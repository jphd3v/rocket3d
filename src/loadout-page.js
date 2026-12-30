import { addElement } from './ui.js';
import { createWeaponSheet } from './weapon-sheet.js';
import { WEAPON_ICONS } from './weapons/icons.js';
import { SPECIALS } from './weapons/index.js';
import { getLoadout, pickSpecial } from './weapons/loadout.js';

// The menu page with all specials, where a player picks those to take along.
export function createLoadoutPage() {
  const list = document.getElementById('menu-loadout-list');
  // On the buttons that open the page, which name their player.
  const summaries = document.querySelectorAll('.loadout-summary');
  const showSheet = createWeaponSheet(
    document.getElementById('menu-loadout-sheet')
  );
  const rows = SPECIALS.map(createRow);
  let player = 0;

  function createRow(weapon) {
    const { svg, color } = WEAPON_ICONS[weapon.id];
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'menu-list-item loadout-row';
    row.style.setProperty('--weapon-color', color);
    addElement(row, 'loadout-icon').innerHTML = svg;
    addElement(row, 'loadout-name', weapon.label);
    row.addEventListener('click', function () {
      pickSpecial(player, weapon.id);
      update();
    });
    list.appendChild(row);
    return row;
  }

  function update() {
    const ids = getLoadout(player);
    for (const summary of summaries) {
      const { dataset } = summary.closest('.menu-loadout-action');
      summary.replaceChildren();
      for (const id of getLoadout(Number(dataset.player))) {
        addElement(summary, 'loadout-icon').innerHTML = WEAPON_ICONS[id].svg;
      }
    }
    rows.forEach(function (row, i) {
      row.classList.toggle('is-taken', ids.includes(SPECIALS[i].id));
    });
  }
  update();

  return {
    // Call it when somebody else has changed what a player carries.
    update: update,
    // Shows what a player carries.
    open: function (index) {
      player = index;
      update();
    },
    // Tells about the weapon of a row, when `item` is one.
    describe: function (item) {
      const index = rows.indexOf(item);
      if (index >= 0) showSheet(SPECIALS[index]);
    },
  };
}
