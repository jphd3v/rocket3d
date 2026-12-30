import { addElement } from './ui.js';
import { WEAPON_ICONS } from './weapons/icons.js';

const METER_BLOCKS = 6;
const METER_LABELS = {
  power: 'POWER',
  rate: 'RATE',
  range: 'RANGE',
  dig: 'DIG',
};

// Adds a sheet that tells what a weapon is good at. Returns show(weapon).
export function createWeaponSheet(parent) {
  const sheet = addElement(parent, 'weapon-about');
  const name = addElement(sheet, 'weapon-name');
  const hint = addElement(sheet, 'weapon-hint');
  const meters = {};
  for (const [key, label] of Object.entries(METER_LABELS)) {
    const row = addElement(sheet, 'weapon-meter');
    addElement(row, 'weapon-meter-label', label);
    meters[key] = [];
    for (let i = 0; i < METER_BLOCKS; i++) {
      meters[key].push(addElement(row, 'weapon-meter-block'));
    }
  }

  return function (weapon) {
    sheet.style.setProperty('--weapon-color', WEAPON_ICONS[weapon.id].color);
    name.textContent = weapon.label;
    hint.textContent = weapon.hint;
    for (const key in meters) {
      const filled = Math.round(weapon.meters[key] * METER_BLOCKS);
      meters[key].forEach(function (block, i) {
        block.classList.toggle('is-filled', i < filled);
      });
    }
  };
}
