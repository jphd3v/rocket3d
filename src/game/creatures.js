import * as THREE from 'three';
import { createBoxGeometry } from './box-geometry.js';
import { getVoxel } from '../world/voxel-world.js';
import { deepWaterOf, liquidAt, surfaceAt } from '../world/liquids.js';

const FISH_COLORS = [0xff7a1f, 0xffc531, 0xf5f0e2, 0xff4f5e, 0x3fd0ff];
const BIRD_COLORS = [0xf4f1e8, 0xe9b04a, 0xd8543a];
const BAT_COLORS = [0x3a2a4a, 0x54365e, 0x2a2438];
const BUTTERFLY_COLORS = [0xffc531, 0xff7ab8, 0x5fd8ff, 0xff8a3a];
const FIREFLY_COLORS = [0xd8ff6a, 0x7dffd8, 0xffd070];
const JELLY_COLORS = [0xff8ad8, 0x7ad8ff, 0xc09aff, 0xffc08a];
const TURTLE_COLORS = [0x8fae5a, 0x6f9a7a];
const WHALE_COLORS = [0x7aa2cc];
const SHY_DISTANCE = 34;

// `side` is 1 for the left wing and -1 for the right one.
function batWing(side) {
  return {
    boxes: [
      [0.7 * side, 0, 0.1, 1.4, 0.1, 1.2],
      [0.25 * side, 0, -0.65, 0.3, 0.1, 0.4],
      [1.25 * side, 0, -0.7, 0.3, 0.1, 0.5],
    ],
    hinge: [0.25 * side, 0.15, 0],
    axis: 'z',
    swing: 0.75 * side,
  };
}

function batWingTip(side, wing) {
  return {
    boxes: [
      [0.5 * side, 0, 0.25, 1, 0.1, 0.9],
      [0.85 * side, 0, -0.4, 0.3, 0.1, 0.5],
      [1.35 * side, 0, 0.35, 0.7, 0.1, 0.5],
    ],
    hinge: [1.4 * side, 0, 0],
    axis: 'z',
    swing: 0.8 * side,
    on: wing,
    lag: 1.1,
  };
}

const FISH = {
  count: 13,
  size: 1.45,
  speed: 5.5,
  panic: 3.4,
  gather: 6.5,
  beat: 9,
  parts: [
    {
      boxes: [
        [0, 0, 0, 0.5, 1.05, 2.3],
        [0, 0.65, -0.1, 0.25, 0.5, 0.9],
      ],
    },
    {
      boxes: [[0, 0, -0.55, 0.22, 1.25, 0.8]],
      hinge: [0, 0, -1.1],
      axis: 'y',
      swing: 0.7,
    },
  ],
};
const BIRD = {
  count: 9,
  size: 1.1,
  speed: 12,
  panic: 1.9,
  gather: 15,
  beat: 8,
  parts: [
    {
      boxes: [
        [0, 0, 0, 0.7, 0.6, 2.2],
        [0, 0.25, 1.2, 0.5, 0.5, 0.6],
      ],
    },
    {
      boxes: [[0.95, 0, 0, 1.9, 0.18, 1]],
      hinge: [0.3, 0.15, 0],
      axis: 'z',
      swing: 0.85,
    },
    {
      boxes: [[-0.95, 0, 0, 1.9, 0.18, 1]],
      hinge: [-0.3, 0.15, 0],
      axis: 'z',
      swing: -0.85,
    },
  ],
};
// Short body, big ears, and wings in two halves of which the outer one trails
// behind the beat.
const BAT = {
  count: 8,
  size: 1.15,
  speed: 13,
  panic: 2,
  gather: 12,
  beat: 17,
  bob: 3,
  dart: 9,
  parts: [
    {
      boxes: [
        [0, 0, 0, 0.6, 0.6, 1.2],
        [0, 0.2, 0.8, 0.55, 0.5, 0.5],
        [0.2, 0.6, 0.75, 0.16, 0.4, 0.12],
        [-0.2, 0.6, 0.75, 0.16, 0.4, 0.12],
      ],
    },
    batWing(1),
    batWing(-1),
    batWingTip(1, 1),
    batWingTip(-1, 2),
  ],
};
const BUTTERFLY = {
  count: 8,
  size: 0.6,
  speed: 4.5,
  panic: 3,
  gather: 9,
  beat: 11,
  // They tumble instead of gliding.
  bob: 2.6,
  parts: [
    { boxes: [[0, 0, 0, 0.25, 0.25, 1.5]] },
    {
      boxes: [
        [0.95, 0, 0.35, 1.7, 0.12, 1.3],
        [0.7, 0, -0.65, 1.2, 0.12, 0.9],
      ],
      hinge: [0.1, 0.1, 0],
      axis: 'z',
      swing: 1.15,
    },
    {
      boxes: [
        [-0.95, 0, 0.35, 1.7, 0.12, 1.3],
        [-0.7, 0, -0.65, 1.2, 0.12, 0.9],
      ],
      hinge: [-0.1, 0.1, 0],
      axis: 'z',
      swing: -1.15,
    },
  ],
};
const FIREFLY = {
  count: 16,
  size: 0.3,
  speed: 2.2,
  panic: 7,
  gather: 13,
  beat: 1.4,
  bob: 2,
  // Lit from inside, and blinking.
  glow: 3.2,
  blinks: true,
  parts: [{ boxes: [[0, 0, 0, 1, 1, 1]] }],
};
function tentacle(x, z) {
  return {
    boxes: [
      [0, -1.1, 0, 0.16, 2.2, 0.16],
      [0.12, -2.8, 0, 0.12, 1.6, 0.12],
    ],
    hinge: [x, -0.5, z],
    axis: 'z',
    swing: 0.28 * (x > 0 ? 1 : -1),
    lag: z,
  };
}
const JELLY = {
  count: 7,
  size: 1.5,
  speed: 1.3,
  panic: 3,
  gather: 17,
  beat: 1.9,
  bob: 4,
  glow: 1.5,
  parts: [
    {
      boxes: [
        [0, 0.55, 0, 1.3, 0.5, 1.3],
        [0, 0, 0, 2, 0.8, 2],
        [0, -0.5, 0, 2.3, 0.3, 2.3],
      ],
    },
    tentacle(0.6, 0.6),
    tentacle(-0.6, 0.6),
    tentacle(0.6, -0.6),
    tentacle(-0.6, -0.6),
  ],
};

function flipper(side) {
  return {
    boxes: [[1.15 * side, 0, -0.1, 2.1, 0.16, 0.8]],
    hinge: [1 * side, -0.1, 1],
    axis: 'z',
    swing: 0.6 * side,
  };
}
const TURTLE = {
  count: 3,
  size: 1.6,
  speed: 3.4,
  panic: 3,
  gather: 9,
  beat: 2.2,
  parts: [
    {
      boxes: [
        [0, 0, 0, 2.5, 0.7, 3.2, 0xffffff],
        [0, 0.45, -0.1, 1.8, 0.5, 2.3, 0x9a8a60],
        [0, -0.4, 0, 2, 0.3, 2.7, 0xfff2c0],
        [0, 0.1, 2, 0.8, 0.7, 1, 0xffffff],
        [1, -0.1, -1.7, 0.6, 0.2, 0.9, 0xffffff],
        [-1, -0.1, -1.7, 0.6, 0.2, 0.9, 0xffffff],
      ],
    },
    flipper(1),
    flipper(-1),
  ],
};

const PALE = 0xe6f4ff;
function whaleFin(side) {
  return {
    boxes: [
      [1.7 * side, 0, -0.4, 3.4, 0.5, 1.9],
      [3.9 * side, 0, -1.1, 1.6, 0.4, 1.4],
    ],
    hinge: [2.7 * side, -1.6, 4.6],
    axis: 'z',
    swing: 0.32 * side,
  };
}
// Longer than a dozen ships in a row.
const WHALE = {
  count: 1,
  size: 2.6,
  speed: 7,
  panic: 1.3,
  gather: 34,
  spread: 0,
  beat: 0.9,
  bob: 3,
  parts: [
    {
      boxes: [
        [0, 0.3, 0, 6, 5, 13],
        [0, -2.4, 1, 5, 0.8, 12, PALE],
        [0, 0.2, 8, 5.2, 4.2, 4],
        [0, -2, 8, 4.6, 0.8, 4, PALE],
        [0, 0, 11, 3.8, 3, 2.4],
        [2.65, -0.6, 8.6, 0.1, 0.6, 0.7, 0x101820],
        [-2.65, -0.6, 8.6, 0.1, 0.6, 0.7, 0x101820],
        [0, 0.6, -8, 4.2, 3.6, 4],
        [0, 2.9, -4.4, 0.7, 1.4, 2],
      ],
    },
    whaleFin(1),
    whaleFin(-1),
    {
      boxes: [[0, 0, -2.4, 2.6, 2.1, 5]],
      hinge: [0, 0.8, -9.6],
      axis: 'x',
      swing: 0.2,
    },
    {
      boxes: [
        [2, 0, -1, 3.2, 0.5, 2.1],
        [-2, 0, -1, 3.2, 0.5, 2.1],
        [3.7, 0, -1.9, 1.3, 0.4, 1.7],
        [-3.7, 0, -1.9, 1.3, 0.4, 1.7],
      ],
      hinge: [0, 0, -4.6],
      axis: 'x',
      swing: 0.35,
      on: 3,
      lag: 0.8,
    },
  ],
};
// `swims`: lives in the deep water of the level.
const FLYERS = {
  fish: { kind: FISH, colors: FISH_COLORS, swims: true },
  jelly: { kind: JELLY, colors: JELLY_COLORS, swims: true },
  turtle: { kind: TURTLE, colors: TURTLE_COLORS, swims: true },
  whale: { kind: WHALE, colors: WHALE_COLORS, swims: true },
  bird: { kind: BIRD, colors: BIRD_COLORS },
  bat: { kind: BAT, colors: BAT_COLORS },
  butterfly: { kind: BUTTERFLY, colors: BUTTERFLY_COLORS },
  firefly: { kind: FIREFLY, colors: FIREFLY_COLORS },
};

// Schools of voxel fish and flocks of `level.flyers`. A school steers between
// open spots as one body; its members trail it loosely and scatter when the
// rocket comes close. `leap(x, z)` is called where a fish breaks the surface.
export function createCreatures(stage, level, leap) {
  const world = stage.world;
  const groups = [];

  // Whether this is a place for fish, or for flyers that `overLava` keeps in or
  // out of the lava caves.
  function isHome(group, x, y, z) {
    const liquid = liquidAt(level, x, z, y);
    const isUnder = liquid !== null && y < surfaceAt(liquid, x, z);
    if (group.water) return isUnder && liquid === group.water;
    if (isUnder) return false;
    const isOverLava = liquid !== null && liquid.type === 'lava';
    return group.overLava === undefined || group.overLava === isOverLava;
  }

  function isOpen(x, y, z) {
    return getVoxel(world, Math.floor(x), Math.floor(y), Math.floor(z)) === 0;
  }

  function canEnter(group, x, y, z) {
    return isHome(group, x, y, z) && isOpen(x, y, z);
  }

  function hasRoom(p, radius) {
    return (
      isOpen(p.x, p.y, p.z) &&
      isOpen(p.x + radius, p.y, p.z) &&
      isOpen(p.x - radius, p.y, p.z) &&
      isOpen(p.x, p.y, p.z + radius) &&
      isOpen(p.x, p.y, p.z - radius) &&
      isOpen(p.x, p.y + radius * 0.5, p.z) &&
      isOpen(p.x, p.y - radius * 0.5, p.z)
    );
  }

  function pickPoint(group, out, near) {
    for (let i = 0; i < 60; i++) {
      if (near) {
        out.set(
          near.x + (Math.random() - 0.5) * 130,
          0,
          near.z + (Math.random() - 0.5) * 130
        );
      } else {
        out.set(
          40 + Math.random() * (world.size.x - 80),
          0,
          40 + Math.random() * (world.size.z - 80)
        );
      }
      out.y = group.minY + Math.random() * (group.maxY - group.minY);
      if (!isHome(group, out.x, out.y, out.z)) continue;
      if (hasRoom(out, group.kind.gather)) return true;
    }
    return false;
  }

  function add(kind, colors, minY, maxY, schools, water, overLava) {
    const total = schools * kind.count;
    const meshes = kind.parts.map(function (part) {
      const mesh = new THREE.InstancedMesh(
        createBoxGeometry(part.boxes),
        kind.glow
          ? new THREE.MeshBasicMaterial()
          : new THREE.MeshLambertMaterial({ vertexColors: true }),
        total
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      stage.scene.add(mesh);
      return mesh;
    });
    const group = {
      kind: kind,
      meshes: meshes,
      // Where each hinged part of the member that is being drawn ended up.
      joints: meshes.map(function () {
        return new THREE.Matrix4();
      }),
      minY: minY,
      maxY: maxY,
      // Where fish live; null for flyers.
      water: water,
      overLava: overLava,
      leaps: kind === FISH && maxY > water.y - 6,
      schools: [],
    };
    const color = new THREE.Color();
    for (let s = 0; s < schools; s++) {
      const position = new THREE.Vector3();
      if (!pickPoint(group, position, null)) continue;
      const school = {
        position: position,
        target: position.clone(),
        heading: new THREE.Vector3(1, 0, 0),
        fear: 0,
        // How far its wings and tails are in their beat.
        stroke: 0,
        leaper: -1,
        leapTime: 0,
        members: [],
      };
      const tint = colors[s % colors.length];
      for (let i = 0; i < kind.count; i++) {
        const index = group.schools.length * kind.count + i;
        const slot = new THREE.Vector3().randomDirection();
        const { spread = kind.gather } = kind;
        slot.multiplyScalar(spread * (0.3 + 0.7 * Math.random()));
        slot.y *= water ? 0.45 : 0.5;
        school.members.push({
          index: index,
          slot: slot,
          position: position.clone().add(slot),
          velocity: new THREE.Vector3(),
          phase: Math.random() * 10,
          size: kind.size * (0.7 + Math.random() * 0.6),
        });
        color.set(tint).offsetHSL((Math.random() - 0.5) * 0.04, 0, 0);
        color.multiplyScalar(kind.glow || 1);
        for (let m = 0; m < meshes.length; m++)
          meshes[m].setColorAt(index, color);
      }
      group.schools.push(school);
    }
    for (let m = 0; m < meshes.length; m++) {
      meshes[m].count = group.schools.length * kind.count;
    }
    groups.push(group);
  }

  for (const liquid of level.liquids) {
    if (liquid.type !== 'water') continue;
    add(FISH, FISH_COLORS, liquid.y - 14, liquid.y - 4, 12, liquid);
  }
  const sea = deepWaterOf(level);
  for (const { type, minY, maxY, flocks, overLava } of level.flyers || []) {
    const { kind, colors, swims } = FLYERS[type];
    add(kind, colors, minY, maxY, flocks, swims ? sea : null, overLava);
  }

  const wanted = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const place = new THREE.Matrix4();
  const swing = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const FORWARD = new THREE.Vector3(0, 0, 1);

  function nearestTo(position, places) {
    let nearest = places[0];
    for (const other of places) {
      if (
        other.distanceToSquared(position) < nearest.distanceToSquared(position)
      ) {
        nearest = other;
      }
    }
    return nearest;
  }

  function steer(group, school, threat, dt) {
    const kind = group.kind;
    const distance = school.position.distanceTo(threat);
    school.fear = Math.max(
      school.fear - dt * 0.5,
      distance < SHY_DISTANCE ? 1 - distance / SHY_DISTANCE : 0
    );
    if (school.position.distanceToSquared(school.target) < 80) {
      pickPoint(group, school.target, school.position);
    }
    wanted.subVectors(school.target, school.position).normalize();
    if (school.fear > 0.05) {
      ahead.subVectors(school.position, threat).normalize();
      wanted.addScaledVector(ahead, school.fear * 2).normalize();
    }
    school.heading.lerp(wanted, Math.min(1, dt * 1.6)).normalize();
    const speed = kind.speed * (1 + school.fear * (kind.panic - 1));
    ahead
      .copy(school.position)
      .addScaledVector(school.heading, kind.gather + 3);
    ahead.y = Math.min(group.maxY, Math.max(group.minY, ahead.y));
    if (!canEnter(group, ahead.x, ahead.y, ahead.z)) {
      pickPoint(group, school.target, school.position);
      school.heading.multiplyScalar(-0.6).addScaledVector(wanted, 0.2);
      school.heading.normalize();
      return;
    }
    school.position.addScaledVector(school.heading, speed * dt);
    school.position.y = Math.min(
      group.maxY,
      Math.max(group.minY, school.position.y)
    );
  }

  function moveMember(group, school, member, elapsed, dt) {
    const loose = 1 + school.fear * 1.3;
    wanted.copy(school.position).addScaledVector(member.slot, loose);
    wanted.y +=
      Math.sin(elapsed * 0.9 + member.phase) * (group.kind.bob || 0.8);
    if (group.kind.dart) {
      wanted.x += Math.sin(elapsed * 2.9 + member.phase * 5) * group.kind.dart;
      wanted.z += Math.sin(elapsed * 2.3 + member.phase * 7) * group.kind.dart;
    }
    wanted.sub(member.position).multiplyScalar(1.7);
    wanted.addScaledVector(school.heading, group.kind.speed * 0.7);
    member.velocity.lerp(wanted, Math.min(1, dt * 3.2));
    const p = member.position;
    const v = member.velocity;
    if (!canEnter(group, p.x + v.x * dt * 4, p.y, p.z)) v.x *= -0.5;
    if (!canEnter(group, p.x, p.y, p.z + v.z * dt * 4)) v.z *= -0.5;
    if (!canEnter(group, p.x, p.y + v.y * dt * 4, p.z)) v.y *= -0.5;
    p.addScaledVector(v, dt);
    if (group.water) {
      p.y = Math.min(p.y, surfaceAt(group.water, p.x, p.z) - 1.2);
    }
  }

  // One fish of a school jumps clear of the water now and then.
  function updateLeap(school, water, dt) {
    if (school.leaper < 0) {
      if (Math.random() > dt * 0.16) return;
      school.leaper = Math.floor(Math.random() * school.members.length);
      const member = school.members[school.leaper];
      const { x, z } = member.position;
      const surface = surfaceAt(water, x, z);
      if (!isOpen(x, surface + 8, z)) {
        school.leaper = -1;
        return;
      }
      member.position.y = surface - 0.4;
      member.velocity.copy(school.heading).multiplyScalar(9);
      member.velocity.y = 12 + Math.random() * 4;
      leap(x, z);
      return;
    }
    const member = school.members[school.leaper];
    member.velocity.y -= 24 * dt;
    member.position.addScaledVector(member.velocity, dt);
    const { x, y, z } = member.position;
    if (y < surfaceAt(water, x, z) - 0.5 && member.velocity.y < 0) {
      leap(x, z);
      school.leaper = -1;
    }
  }

  function draw(group, school, member) {
    const { kind, joints } = group;
    wanted.copy(member.velocity).normalize();
    if (wanted.lengthSq() < 0.5) wanted.copy(FORWARD);
    ahead.copy(member.position).add(wanted);
    // Matrix4.lookAt points +z from target to eye.
    place.lookAt(ahead, member.position, THREE.Object3D.DEFAULT_UP);
    turn.setFromRotationMatrix(place);
    const stroke = school.stroke + member.phase * 3;
    const blink = kind.blinks
      ? Math.max(0.15, 0.5 + 0.6 * Math.sin(stroke))
      : 1;
    size.setScalar(member.size * blink);
    place.compose(member.position, turn, size);
    for (let m = 0; m < kind.parts.length; m++) {
      const part = kind.parts[m];
      if (!part.hinge) {
        group.meshes[m].setMatrixAt(member.index, place);
        continue;
      }
      const joint = joints[m];
      const beat = Math.sin(stroke - (part.lag || 0));
      if (part.axis === 'x') swing.makeRotationX(beat * part.swing);
      else if (part.axis === 'y') swing.makeRotationY(beat * part.swing);
      else swing.makeRotationZ(beat * part.swing);
      joint.makeTranslation(part.hinge[0], part.hinge[1], part.hinge[2]);
      joint.multiply(swing).premultiply(part.on ? joints[part.on] : place);
      group.meshes[m].setMatrixAt(member.index, joint);
    }
  }

  // `threats` are the places of the ships that they shy away from.
  return function updateCreatures(threats, elapsed, dt) {
    for (let g = 0; g < groups.length; g++) {
      const group = groups[g];
      let hasMoved = false;
      for (let s = 0; s < group.schools.length; s++) {
        const school = group.schools[s];
        const threat = nearestTo(school.position, threats);
        // Far schools keep still: nobody can see them move.
        if (school.position.distanceToSquared(threat) > 90000) continue;
        hasMoved = true;
        steer(group, school, threat, dt);
        school.stroke += group.kind.beat * (1 + school.fear * 0.8) * dt;
        if (group.leaps) updateLeap(school, group.water, dt);
        for (let i = 0; i < school.members.length; i++) {
          const member = school.members[i];
          if (i !== school.leaper)
            moveMember(group, school, member, elapsed, dt);
          draw(group, school, member);
        }
      }
      if (!hasMoved) continue;
      for (let m = 0; m < group.meshes.length; m++) {
        group.meshes[m].instanceMatrix.needsUpdate = true;
      }
    }
  };
}
