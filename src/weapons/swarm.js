import * as THREE from 'three';
import { LOOK } from '../render/particles.js';
import { createHomers } from './homers.js';

export const SWARM = {
  id: 'swarm',
  label: 'SWARM',
  hint: 'Hold to mark rivals, let go to fire',
  meters: { power: 0.5, rate: 0.1, range: 0.8, dig: 0.3 },
  fireIntervalMs: 7500,
  kick: 1.2,
  recoil: 1,
  shake: 0.25,
  mostMarks: 6,
  create: createSwarm,
};

const MOST_PER_SHIP = 3;
// In physics steps, from one mark to the next and from one missile to the next.
const MARK_STEPS = 9;
const LAUNCH_STEPS = 4;
// How far the missiles fan out before they turn to their ships.
const FAN = 0.45;

const KIND = {
  limit: SWARM.mostMarks,
  speed: 1.5,
  lifetime: 145,
  // Low enough that a ship which crosses its way can shake most of them off.
  turnRate: 1.8,
  scale: 0.6,
  crater: 6,
  rubble: { count: 14, jet: 0.4, burst: 0.7, spray: 0.4, big: 0.1 },
  directDamage: 8,
  blastRadius: 9,
  blastDamage: 6,
  blastForce: 0.8,
  // Ribbons that stay in the air for a moment and shine in caves too.
  smoke: {
    look: LOOK.GLOW,
    color: [2.4, 0.9, 1.5],
    alpha: 0.8,
    size: 0.36,
    growth: 0,
    gravity: 0,
    drag: 6,
    life: 0.8,
  },
  glow: { radius: 0.9, color: [6, 2.2, 3.6] },
  bang: 0.4,
  sound: 'swarm',
};

export function countMarks(marks, ship) {
  let count = 0;
  for (const mark of marks) if (mark === ship) count++;
  return count;
}

// Many small missiles, one for each mark. A press marks the ship that is locked,
// and whoever holds the trigger marks the ships around the crosshair as well.
function createSwarm(kit, tell) {
  const { ship, gunnery, pursuit, sounds } = kit;
  const homers = createHomers(kit, tell, KIND);
  const course = new THREE.Vector3();
  // Ships, each as often as missiles will follow it.
  const marks = [];
  // The marks that still wait for their missile.
  const waiting = [];
  let launched = 0;
  let pause = 0;
  let isMarking = false;
  // Steps until the next mark.
  let rest = 0;

  function isOpen(target) {
    return target.physics.state.active && !pursuit.isCovered(target);
  }

  // The ship closest to the crosshair of those with the fewest marks, or null.
  function findNext() {
    let best = null;
    let fewest = MOST_PER_SHIP;
    for (const target of kit.getAimedAt()) {
      const count = countMarks(marks, target);
      if (count >= fewest || !isOpen(target)) continue;
      fewest = count;
      best = target;
    }
    return best;
  }

  function add(target, count) {
    for (let i = 0; i < count; i++) marks.push(target);
    sounds.mark(marks.length);
    rest = MARK_STEPS;
  }

  // Flares and the end of a ship take its marks away.
  function dropMarks() {
    const { active, hitStopActive } = ship.physics.state;
    if (!active || !(isMarking || hitStopActive)) {
      marks.length = 0;
      rest = 0;
    }
    for (let i = marks.length - 1; i >= 0; i--) {
      if (!isOpen(marks[i])) marks.splice(i, 1);
    }
    isMarking = false;
  }

  function launchNext() {
    if (!ship.physics.state.active) waiting.length = 0;
    if (waiting.length === 0 || --pause > 0) return;
    pause = LAUNCH_STEPS;
    const angle = (launched / SWARM.mostMarks) * Math.PI * 2;
    gunnery.spread(angle, FAN, course);
    homers.launch(course, waiting.shift());
    launched++;
  }

  return {
    marks: marks,
    // Once per physics step while the trigger is held.
    mark: function () {
      isMarking = true;
      if (rest > 0) {
        rest--;
        return;
      }
      if (marks.length === SWARM.mostMarks) return;
      const locked = kit.getLockedTarget();
      if (marks.length === 0 && locked && isOpen(locked)) {
        add(locked, MOST_PER_SHIP);
        return;
      }
      const target = findNext();
      if (target) add(target, 1);
    },
    fire: function () {
      waiting.push(...marks);
      marks.length = 0;
      launched = 0;
      pause = 0;
    },
    follow: homers.follow,
    clear: function () {
      waiting.length = 0;
      homers.clear();
    },
    update: function () {
      dropMarks();
      launchNext();
      homers.update();
    },
    draw: homers.draw,
  };
}
