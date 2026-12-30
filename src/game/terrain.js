import { Vector3 } from 'three';
import {
  CHANGE,
  createChangeWriter,
  readChanges,
} from '../net/terrain-code.js';
import { blastTerrain } from '../world/craters.js';
import { fillWithFoam } from '../world/foam.js';
import {
  applyLater,
  destroyVoxel,
  getVoxel,
  setVoxel,
  setVoxelLater,
} from '../world/voxel-world.js';

// Changes that nobody waits for are sent this often.
const STEPS_PER_BATCH = 15;
// Numbers with a fraction travel as one byte.
const REACH_SCALE = 10;
const NORMAL_SCALE = 127;
const SHARE_SCALE = 255;
const RUBBLE_SCALE = 100;

function ignore() {}

// All that changes the terrain during flight goes through here. For somebody
// who plays at one computer it happens at once. In a room a change is only sent,
// and everybody makes it when it comes back from there: this way all make the
// same changes in the same order, and their levels stay the same. What follows
// from a change (what falls, settles and burns down) is left to chance, so one
// computer decides it for all.
//
// ships: by seat. room: see net/room.js, or null.
export function createTerrain(world, ships, room) {
  const urgent = createChangeWriter();
  const patient = createChangeWriter();
  const normal = new Vector3();
  const rubble = { count: 0, jet: 0, burst: 0, spray: 0, big: 0 };
  let stepCount = 0;

  // While the connection is lost, changes are left out: made here alone, they
  // would set this level apart from the others.
  function isShared() {
    return room !== null && !room.isOver;
  }

  function add(writer, change, ...numbers) {
    const seat = ships.indexOf(world.shooter);
    if (writer.isDone(seat)) room.send(writer.take());
    writer.add(seat, change, ...numbers);
  }

  const terrain = {
    // Called for a part that nothing holds up any more and for one that has
    // reached the ground, see `fall` and `land` in collapse.js.
    onFall: ignore,
    onLand: ignore,
    // Whether changes from before this player came or came back are being made,
    // of which nothing should be seen or heard.
    isJoining: false,
  };

  // Whether this computer decides what falls, settles and burns down.
  terrain.decides = function () {
    return !room || room.decides();
  };

  // See `blastTerrain`.
  terrain.blast = function (x, y, z, reach, options) {
    if (!isShared()) {
      blastTerrain(world, x, y, z, reach, options);
      return;
    }
    const { heat = 0, rubble: thrown } = options;
    if (options.normal) {
      normal.copy(options.normal).multiplyScalar(NORMAL_SCALE).round();
    } else normal.set(0, 0, 0);
    add(
      urgent,
      CHANGE.BLAST,
      x,
      y,
      z,
      Math.round(reach * REACH_SCALE),
      normal.x,
      normal.y,
      normal.z,
      Math.round(heat * SHARE_SCALE),
      thrown.count,
      Math.round(thrown.jet * RUBBLE_SCALE),
      Math.round(thrown.burst * RUBBLE_SCALE),
      Math.round(thrown.spray * RUBBLE_SCALE),
      Math.round(thrown.big * RUBBLE_SCALE)
    );
  };

  // Takes a single voxel away.
  terrain.destroy = function (x, y, z) {
    if (isShared()) add(urgent, CHANGE.DESTROY, x, y, z);
    else destroyVoxel(world, x, y, z);
  };

  // Leaves a voxel glowing or on fire.
  terrain.scorch = function (x, y, z) {
    if (isShared()) add(urgent, CHANGE.SCORCH, x, y, z);
    else world.onScorch(x, y, z);
  };

  // Tells that `count` voxels around a place were destroyed one by one.
  terrain.crater = function (x, y, z, reach, count) {
    if (isShared()) {
      const size = Math.round(reach * REACH_SCALE);
      add(urgent, CHANGE.CRATER, x, y, z, size, count);
    } else world.onCrater(x, y, z, reach, count);
  };

  // See `fillWithFoam`.
  terrain.foam = function (x, y, z, reach) {
    if (isShared()) {
      add(urgent, CHANGE.FOAM, x, y, z, Math.round(reach * REACH_SCALE));
    } else fillWithFoam(world, x, y, z, reach);
  };

  // Turns a voxel into something else within a moment, if it is still `from`
  // then.
  terrain.replace = function (x, y, z, from, to) {
    if (!isShared()) setVoxelLater(world, x, y, z, from, to);
    else if (terrain.decides()) {
      add(patient, CHANGE.REPLACE, x, y, z, from, to);
    }
  };

  terrain.fall = function (start, center, crumbles) {
    if (isShared()) {
      add(
        urgent,
        CHANGE.FALL,
        start.x,
        start.y,
        start.z,
        center.x,
        center.y,
        center.z,
        crumbles ? 1 : 0
      );
    } else terrain.onFall(start, center, crumbles);
  };

  // `share` 0 to 1 is how much of the part breaks.
  terrain.land = function (id, drop, share) {
    if (isShared()) {
      add(urgent, CHANGE.LAND, id, drop, Math.round(share * SHARE_SCALE));
    } else terrain.onLand(id, drop, share);
  };

  const makers = {
    [CHANGE.BLAST]: function ([x, y, z, reach, nx, ny, nz, heat, ...thrown]) {
      const [count, jet, burst, spray, big] = thrown;
      normal.set(nx, ny, nz).divideScalar(NORMAL_SCALE);
      rubble.count = count;
      rubble.jet = jet / RUBBLE_SCALE;
      rubble.burst = burst / RUBBLE_SCALE;
      rubble.spray = spray / RUBBLE_SCALE;
      rubble.big = big / RUBBLE_SCALE;
      blastTerrain(world, x, y, z, reach / REACH_SCALE, {
        normal: normal.lengthSq() > 0 ? normal : null,
        heat: heat / SHARE_SCALE,
        rubble: rubble,
      });
      // The cracks in ice, which make the next hole larger, must not depend on
      // when this computer gets around to them.
      applyLater(world);
    },
    [CHANGE.DESTROY]: function ([x, y, z]) {
      destroyVoxel(world, x, y, z);
    },
    [CHANGE.SCORCH]: function ([x, y, z]) {
      world.onScorch(x, y, z);
    },
    [CHANGE.CRATER]: function ([x, y, z, reach, count]) {
      world.onCrater(x, y, z, reach / REACH_SCALE, count);
    },
    [CHANGE.REPLACE]: function ([x, y, z, from, to]) {
      if (getVoxel(world, x, y, z) === from) setVoxel(world, x, y, z, to);
    },
    [CHANGE.FALL]: function ([x, y, z, centerX, centerY, centerZ, crumbles]) {
      terrain.onFall(
        { x, y, z },
        { x: centerX, y: centerY, z: centerZ },
        crumbles === 1
      );
    },
    [CHANGE.LAND]: function ([id, drop, share]) {
      terrain.onLand(id, drop, share / SHARE_SCALE);
    },
    [CHANGE.FOAM]: function ([x, y, z, reach]) {
      fillWithFoam(world, x, y, z, reach / REACH_SCALE);
    },
  };

  function make(change, numbers) {
    makers[change](numbers);
  }

  // Makes changes from before this player came or came back.
  function catchUp(bytes) {
    terrain.isJoining = true;
    const { onRubble, onCrater, onIceCrack } = world;
    Object.assign(world, {
      onRubble: ignore,
      onCrater: ignore,
      onIceCrack: ignore,
    });
    readChanges(bytes, make);
    Object.assign(world, { onRubble, onCrater, onIceCrack });
    terrain.isJoining = false;
  }

  // Makes all changes so far, and from here on those that come from the room.
  terrain.join = function () {
    return room.followTerrain(function (bytes, isOld, shooter) {
      if (isOld) {
        catchUp(bytes);
        return;
      }
      world.shooter = ships[shooter] || null;
      readChanges(bytes, make);
      world.shooter = null;
    });
  };

  // Once per physics step.
  terrain.send = function () {
    if (!isShared()) return;
    if (!urgent.isEmpty()) room.send(urgent.take());
    if (stepCount++ % STEPS_PER_BATCH === 0 && !patient.isEmpty()) {
      room.send(patient.take());
    }
  };

  return terrain;
}
