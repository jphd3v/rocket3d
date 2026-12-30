import { NO_BUTTON } from './gamepad.js';
import { pop, press } from './pop.js';
import { addElement } from './ui.js';
import { createWeaponSheet } from './weapon-sheet.js';
import { DRILL_BEAM } from './weapons/drill-beam.js';
import { FLARES } from './weapons/flares.js';
import { FOAM_GUN } from './weapons/foam-gun.js';
import { WEAPON_ICONS } from './weapons/icons.js';
import { GUN, READY_SOUND_MS } from './weapons/index.js';

const OPEN_MS = 2400;
// The signs are small and beside the eye, so they give way far.
const PRESS_DEPTH = 0.78;
// The sign of a weapon with shorter pauses would only flicker.
const SLOW_MS = 200;
// By the name of their trigger.
const TOOLS = { drill: DRILL_BEAM, foam: FOAM_GUN, flares: FLARES };

function roundReadiness(weapon, progress) {
  return weapon.fireIntervalMs > SLOW_MS ? Math.round(progress * 40) / 40 : 1;
}

// There is only room for the number of a button that has no name.
function shorten(name) {
  return name.replace('Button ', '');
}

// Fills an element with the weapons that are always at hand and the specials on
// board, the special that is ready in front, and the keys or buttons that use
// them. After a change the card opens and tells what the special is good at, and
// at a pad it says how to get another one. The flares blink when a missile comes.
//
// Returns { update(uiState, currentTime, isAtPad, isHunted),
// setKeys({ fire, special, next, swap, flares, drill, foam }) }.
export function createWeaponCard(card) {
  const showSheet = createWeaponSheet(card);
  const offer = addElement(card, 'weapon-offer');
  const strip = addElement(card, 'weapon-strip');
  const tools = Object.keys(TOOLS).map(createTool);
  const gunSlot = addSlot(GUN, 'is-gun');
  const gunKey = addElement(gunSlot, 'weapon-key');
  const specialKey = addElement(strip, 'weapon-key');
  const nextSign = addElement(strip, 'weapon-slot weapon-next');
  const nextKey = addElement(nextSign, 'weapon-key');
  addElement(nextSign, 'weapon-arrows', '⇄');
  // How often each trigger had been pulled when its sign last moved.
  const seenPulls = { fire: 0, fireSpecial: 0, flares: 0, drill: 0, foam: 0 };
  let slots = [];
  let carried = null;
  let shown = null;
  let closeTime = 0;
  let isOpen = false;
  let readiness = -1;

  function addSlot(weapon, className) {
    const { svg, color } = WEAPON_ICONS[weapon.id];
    const slot = addElement(strip, 'weapon-slot ' + className);
    slot.style.setProperty('--weapon-color', color);
    slot.innerHTML = svg;
    return slot;
  }

  function createTool(trigger) {
    const slot = addSlot(TOOLS[trigger], 'is-tool');
    const key = addElement(slot, 'weapon-key');
    return { trigger, slot, key, readiness: -1 };
  }

  function load(weapons) {
    for (const slot of slots) slot.remove();
    carried = weapons;
    slots = carried.map(function (weapon) {
      return addSlot(weapon, 'is-special');
    });
    strip.append(nextSign);
    shown = null;
  }

  function show(weapon) {
    carried.forEach(function (candidate, i) {
      slots[i].classList.toggle('is-chosen', candidate === weapon);
      slots[i].classList.remove('is-refused', 'is-held');
      slots[i].style.removeProperty('--ready');
    });
    slots[carried.indexOf(weapon)].append(specialKey);
    showSheet(weapon);
  }

  function setOpen(value) {
    isOpen = value;
    card.classList.toggle('is-open', isOpen);
  }

  // The sign stays down while its trigger is held.
  function answerPull(trigger, { pulls, isDown }, slot) {
    slot.classList.toggle('is-held', isDown[trigger] === true);
    if (seenPulls[trigger] === pulls[trigger]) return;
    seenPulls[trigger] = pulls[trigger];
    // A tap can be over before the picture shows it.
    if (!isDown[trigger]) press(slot, PRESS_DEPTH);
  }

  // A sign that is ready again jumps, but not under a trigger that is held, which
  // pushes it down at the same moment.
  function popReady(trigger, { held }, slot) {
    if (!held[trigger]) pop(slot);
  }

  function updateTool(tool, uiState, isHunted) {
    const { trigger, slot } = tool;
    const state = uiState.tools[trigger];
    slot.classList.toggle('is-refused', state.isRefused);
    if (trigger === 'flares') {
      slot.classList.toggle('is-needed', isHunted && state.ready >= 1);
    }
    answerPull(trigger, uiState, slot);
    const ready = roundReadiness(TOOLS[trigger], state.ready);
    if (ready === tool.readiness) return;
    if (ready === 1 && tool.readiness >= 0) popReady(trigger, uiState, slot);
    tool.readiness = ready;
    slot.style.setProperty('--ready', ready);
  }

  // Once per frame, with the uiState of the weapons.
  function update(uiState, currentTime, isAtPad, isHunted) {
    card.classList.toggle('is-at-pad', isAtPad);
    for (const tool of tools) updateTool(tool, uiState, isHunted);
    const { weapon } = uiState;
    if (uiState.carried !== carried) load(uiState.carried);
    if (weapon !== shown) {
      if (shown) press(nextSign, PRESS_DEPTH);
      shown = weapon;
      readiness = -1;
      closeTime = currentTime + OPEN_MS;
      show(weapon);
      setOpen(true);
    } else if (isOpen && currentTime > closeTime) {
      setOpen(false);
    }
    const slot = slots[carried.indexOf(weapon)];
    slot.classList.toggle('is-refused', uiState.specialRefused);
    answerPull('fire', uiState, gunSlot);
    answerPull('fireSpecial', uiState, slot);
    const ready = roundReadiness(weapon, uiState.cooldownProgress);
    if (ready === readiness) return;
    const isWorthTelling = weapon.fireIntervalMs > READY_SOUND_MS;
    if (ready === 1 && readiness >= 0 && isWorthTelling) {
      popReady('fireSpecial', uiState, slot);
    }
    readiness = ready;
    slot.style.setProperty('--ready', ready);
  }

  return {
    update: update,
    setKeys: function (names) {
      const { fire, special, next, swap } = names;
      for (const { trigger, slot, key } of tools) {
        key.textContent = shorten(names[trigger]);
        slot.hidden = names[trigger] === NO_BUTTON;
      }
      gunKey.textContent = shorten(fire);
      specialKey.textContent = shorten(special);
      nextKey.textContent = shorten(next);
      offer.textContent = swap + ' takes another weapon here';
    },
  };
}
