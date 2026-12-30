import * as THREE from 'three';
import { lerp } from '../math.js';
import { raycastVoxelSegment } from '../voxel-ray-traversal.js';
import { liquidAt } from '../world/liquids.js';
import { createRandom } from '../world/noise.js';

const PLACES = 60;
const STEPS_BETWEEN_LOOKS = 30;
const SPACING = 45;
// How much a place loses with the distance to the nearest ship of the own team.
const MATE_PULL = 0.3;
// Close enough to be back in the fight soon, too far to be shot at once.
const BEST_DISTANCE = 190;
const LEAST_DISTANCE = 110;
// Longer than any level, so that places too close come last.
const FAR_MISS = 10000;
const HEADINGS = 12;
const CLEARANCE = 13;
const LIQUID_GAP = 14;
// Keeps the camera out of the mist as well, which hangs below clouds.
const LID_GAP = 20;
const VIEW = 120;
// Places around a base: how many are enough, how many to try in each circle, how
// far these are from its pad and how high above.
const BASE_PLACES = 4;
const BASE_TRIES = 8;
const BASE_REACHES = [55, 80, 110];
const BASE_HEIGHT = 36;

// How many places to know from the start, and how to find them.
const SCOUTED = 14;
const SCOUT_TRIES = 600;
const SCOUT_REACH = [30, 130];
// Small caves have no room for the usual spacing.
const TIGHT_SPACING = 25;
const BORDER = 60;

// How far apart two players begin who fly without a match.
const WING_GAP = 14;

// Where the ships enter a level, players first: [{ position, yaw }]. In a match
// they begin far from each other, otherwise the first two side by side.
export function getStarts(level, playerCount, isMatch) {
  const { x, y, z, yaw = 0 } = level.start;
  const starts = [{ position: new THREE.Vector3(x, y, z), yaw: yaw }];
  if (playerCount > 1 && !isMatch) {
    const beside = new THREE.Vector3(
      x + Math.cos(yaw) * WING_GAP,
      y,
      z - Math.sin(yaw) * WING_GAP
    );
    starts.push({ position: beside, yaw: yaw });
  }
  for (const place of level.rivalStarts) {
    starts.push({ position: new THREE.Vector3().fromArray(place), yaw: 0 });
  }
  return starts;
}

// Finds places where ships can enter a level and come back into a match. It
// scouts some at first, and remembers where ships have flown, because that is
// open air with a way out.
//
// starts: [{ position, yaw }], the places to begin with. bases: see bases.js, or
// null; with them ships come back near a base of their team.
export function createSpawnPlaces(ships, starts, world, bases) {
  const { level, size } = world;
  const places = starts.slice();
  let stepCount = 0;
  const end = new THREE.Vector3();
  const padSpot = new THREE.Vector3();

  function isNew({ x, y, z }, spacing) {
    if (y > world.lid - LID_GAP) return false;
    const liquid = liquidAt(level, x, z, y);
    const isDeep = liquid !== null && liquid.isDeep;
    if (liquid && !isDeep && y < liquid.y + LIQUID_GAP) return false;
    return places.every(function ({ position }) {
      const { x: px, y: py, z: pz } = position;
      return Math.hypot(x - px, y - py, z - pz) > spacing;
    });
  }

  function roomTowards(position, x, y, z) {
    end.set(x, y, z).multiplyScalar(VIEW).add(position);
    const hit = raycastVoxelSegment(world, position, end);
    return hit ? hit.distance : VIEW;
  }

  // Goes on from known places to others in sight, so that all have a way out.
  // The same ones on every computer.
  function scout() {
    const random = createRandom(places.length);
    const spot = new THREE.Vector3();
    for (let i = 0; i < SCOUT_TRIES && places.length < SCOUTED; i++) {
      const from = places[Math.floor(random() * places.length)].position;
      const yaw = random() * Math.PI * 2;
      const reach = lerp(SCOUT_REACH[0], SCOUT_REACH[1], random());
      spot.set(Math.sin(yaw), random() * 0.6 - 0.3, Math.cos(yaw));
      spot.multiplyScalar(reach).add(from);
      if (spot.x < BORDER || spot.x > size.x - BORDER) continue;
      if (spot.z < BORDER || spot.z > size.z - BORDER) continue;
      const spacing = i < SCOUT_TRIES / 2 ? SPACING : TIGHT_SPACING;
      if (!isNew(spot, spacing)) continue;
      if (raycastVoxelSegment(world, from, spot)) continue;
      const freeYaw = findYaw(spot, level.start);
      if (freeYaw === null) continue;
      places.push({ position: spot.clone(), yaw: freeYaw });
    }
  }

  function scoutBase({ pad }) {
    const height = Math.min(pad.y + BASE_HEIGHT, world.lid - LID_GAP);
    padSpot.set(pad.x, height, pad.z);
    const enough = places.length + BASE_PLACES;
    for (const reach of BASE_REACHES) {
      for (let i = 0; i < BASE_TRIES; i++) {
        if (places.length === enough) return;
        const angle = (i / BASE_TRIES) * Math.PI * 2;
        const position = new THREE.Vector3(
          pad.x + Math.cos(angle) * reach,
          height,
          pad.z + Math.sin(angle) * reach
        );
        if (!isNew(position, SPACING)) continue;
        if (raycastVoxelSegment(world, padSpot, position)) continue;
        const yaw = findYaw(position, level.start);
        if (yaw !== null) places.push({ position: position, yaw: yaw });
      }
    }
  }

  // The pad of the own base that is closest to the fighting, or null. While all
  // are free, that of the base where the team begins.
  function findHome(ship) {
    if (!bases) return null;
    const areFree = bases.list.every(function ({ owner }) {
      return owner === null;
    });
    let home = null;
    let least = Number.POSITIVE_INFINITY;
    for (const { owner, starter, pad } of bases.list) {
      if ((areFree ? starter : owner) !== ship.team) continue;
      const { distance } = findNearest(ship.opponents, padSpot.copy(pad));
      if (home && distance >= least) continue;
      least = distance;
      home = pad;
    }
    return home;
  }

  function findNearest(others, position) {
    let nearest = null;
    let least = Number.POSITIVE_INFINITY;
    for (const other of others) {
      if (!other.physics.state.active) continue;
      const distance = other.rocket.position.distanceTo(position);
      if (distance >= least) continue;
      least = distance;
      nearest = other;
    }
    return { ship: nearest, distance: least };
  }

  // Looks towards a point, unless a wall is in the way. Null in a place that is
  // too narrow, which rubble can make it.
  function findYaw(position, { x, z }) {
    const wantedYaw = Math.atan2(x - position.x, z - position.z);
    let best = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    if (roomTowards(position, 0, 1, 0) < CLEARANCE) return null;
    if (roomTowards(position, 0, -1, 0) < CLEARANCE) return null;
    for (let i = 0; i < HEADINGS; i++) {
      const yaw = wantedYaw + (i / HEADINGS) * Math.PI * 2;
      const room = roomTowards(position, Math.sin(yaw), 0, Math.cos(yaw));
      if (room < CLEARANCE) return null;
      const score = room + 50 * Math.cos(yaw - wantedYaw);
      if (score <= bestScore) continue;
      best = yaw;
      bestScore = score;
    }
    return best;
  }

  // How badly a place suits a ship, lowest is best. `homeDistance` is null for one
  // that has no base.
  function rate(enemyDistance, mateDistance, homeDistance) {
    const least = Math.min(enemyDistance, mateDistance);
    // Where every place is close to somebody, the farthest one has to do.
    if (least < SPACING) return 2 * FAR_MISS - least;
    if (enemyDistance < LEAST_DISTANCE) return FAR_MISS - enemyDistance;
    if (homeDistance !== null) return homeDistance;
    const lonely = Number.isFinite(mateDistance) ? MATE_PULL * mateDistance : 0;
    if (!Number.isFinite(enemyDistance)) return lonely;
    return Math.abs(enemyDistance - BEST_DISTANCE) + lonely;
  }

  scout();
  if (bases) bases.list.forEach(scoutBase);
  const known = places.length;
  let oldest = known;

  function getStart(ship) {
    return places[ships.indexOf(ship) % known];
  }

  return {
    // The place that a ship has for itself: { position, yaw }.
    getStart: getStart,
    // Once per physics step.
    remember: function () {
      if (stepCount++ % STEPS_BETWEEN_LOOKS !== 0) return;
      for (const { rocket, physics } of ships) {
        if (!physics.state.active || !isNew(rocket.position, SPACING)) {
          continue;
        }
        const place = { position: rocket.position.clone(), yaw: 0 };
        if (places.length < PLACES) places.push(place);
        else {
          places[oldest] = place;
          oldest = oldest + 1 < PLACES ? oldest + 1 : known;
        }
      }
    },
    // The best place in a match: { position, yaw }.
    pick: function (ship) {
      const mates = ships.filter(function (other) {
        return other !== ship && other.team === ship.team;
      });
      const home = findHome(ship);
      const choices = [];
      for (const { position } of places) {
        const enemy = findNearest(ship.opponents, position);
        const mate = findNearest(mates, position);
        if (!enemy.ship && !mate.ship && !home) return getStart(ship);
        choices.push({
          position: position,
          towards: home || (enemy.ship || mate.ship).rocket.position,
          miss: rate(
            enemy.distance,
            mate.distance,
            home && position.distanceTo(home)
          ),
        });
      }
      choices.sort(function (a, b) {
        return a.miss - b.miss;
      });
      for (const { position, towards } of choices) {
        const yaw = findYaw(position, towards);
        if (yaw !== null) return { position: position, yaw: yaw };
      }
      return getStart(ship);
    },
  };
}
