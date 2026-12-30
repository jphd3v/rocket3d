import * as THREE from 'three';
import { initFlameSystem } from '../flames.js';
import { createCollapse } from '../game/collapse.js';
import { createDebris } from '../game/debris.js';
import { createExplosions } from '../game/explosions.js';
import { TEAM_LIVERIES } from '../game/liveries.js';
import { createSlipstream, createTrails } from '../game/slipstream.js';
import { createSplashes } from '../game/splashes.js';
import { createTerrain } from '../game/terrain.js';
import { clamp01, lerp, smoothstep } from '../math.js';
import { MOVEMENT_SCALE } from '../physics.js';
import { BOLT } from '../render/bolts.js';
import { LOOK } from '../render/particles.js';
import { getRocketForwardVector } from '../rocket-orientation.js';
import { createRocket } from '../rocket.js';
import { STEP_SECONDS } from '../time-step.js';
import { isSolidAt } from '../world/voxel-world.js';
import { filmCave } from './cave.js';
import { createFlatCave } from './flat-cave.js';
import { createCracks, createScreen } from './screen.js';
import * as script from './script.js';
import { createRamp, createTrack } from './track.js';

// The time of day in the level, in seconds.
const START_TIME = 20;
const TO_CAMERA = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
// From a place in the cave to the one before the flat picture of a cave. It hangs
// in the light outside the level, where there is no haze.
const SHIFT = new THREE.Vector3(0, 174, -420);
const FLAT_Z = script.EYE[2] - script.FLAT_AWAY;
// How bright the picture is and the cave behind it. The ships before the picture
// are in the sun.
const EXPOSURE = { picture: 0.43, cave: 1.1 };
// On the ships in the cave, which would be hard to tell from the rock.
const KEY_LIGHT = { color: 0xfff0d8, strength: 2.2, from: [-0.4, 1, 0.7] };
const SCREEN_LIGHT = 0xbfeaff;
const SCREEN_SPARKS = [3, 4.4, 5];
const IMPACT_FRAMES = 2;
const SHOT = { speed: 210, length: 5, radius: 0.35, color: [5, 3.6, 1.3] };
// In the picture: short and round, as in old games.
const PELLET = { speed: 75, length: 0.7, radius: 0.34, color: [5, 3.6, 1.3] };
const NOSE_REACH = 2.4;
const MISSILE_COLOR = [4.5, 2.2, 0.5];
const MISSILE_SMOKE = {
  look: LOOK.MIST,
  color: [0.72, 0.68, 0.74],
  alpha: 0.7,
  size: 0.5,
  growth: 1.6,
  gravity: -2,
  drag: 2,
  life: 0.9,
};
const CRATER = {
  reach: 13,
  heat: 0,
  rubble: { count: 170, jet: 0, burst: 0.75, spray: 0.35, big: 0.45 },
};
// How far the camera leans into turns, compared with gravity.
const CAMERA_LEAN = 0.22;
const RUSH = 0.42;
// How strong the trails of the ships are. The camera flies through them.
const TRAIL = 0.3;
// The game's effects would play sounds.
const SILENCE = {
  splash: function () {},
};

// Sets up the film of the start menu on a stage that shows `filmCave`. Returns a
// function that moves it on by some seconds.
export function createFilm(stage, camera) {
  const { world, uniforms } = stage;
  const group = new THREE.Group();
  stage.scene.add(group);
  const effects = createExplosions(stage);
  const splashes = createSplashes(stage, filmCave, SILENCE);
  const slipstream = createSlipstream(stage, filmCave);
  const terrain = createTerrain(world, [], null);
  const debris = createDebris(stage, [], terrain);
  const collapse = createCollapse({
    world: world,
    terrain: terrain,
    particles: stage.particles,
    ships: [],
    onRubble: debris.spawn,
    onCrack: function () {},
    onLand: function () {},
    onSink: splashes.onExplosion,
  });
  world.onRubble = debris.spawn;
  world.onCrater = collapse.check;
  const paceAt = createRamp(script.PACE);
  const lookAt = createTrack(script.LOOK);
  const cameraAt = createTrack(script.CAMERA);
  const values = [];
  const point = new THREE.Vector3();
  const side = new THREE.Vector3();
  const nose = new THREE.Vector3();
  const toPlayer = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const target = new THREE.Vector3();
  const actors = Object.entries(script.ROUTES).map(createActor);
  const [leader, hunter] = actors;
  const shots = script.SHOTS.map(createShot);
  const pellets = script.PICTURE_SHOTS.slice();
  const missile = createMissile();
  const cameraSwimmer = splashes.createSwimmer();
  const keyLight = new THREE.DirectionalLight(KEY_LIGHT.color, 0);
  keyLight.position.fromArray(KEY_LIGHT.from);
  group.add(keyLight);
  const view = stage.addView({ camera: camera, index: 0, ship: leader });
  const flatCave = createFlatCave(
    new THREE.Vector3().fromArray(script.EYE).add(SHIFT),
    script.PICTURE_AWAY
  );
  group.add(flatCave.mesh);
  let cracks = null;
  let screen = null;
  let screenHeight = 0;
  let t = 0;
  // Seconds of the story, and the steps of the physics in them.
  let s = 0;
  let steps = 0;
  let shake = 0;
  let impactFrames = 0;

  function createActor([team, { flat, deep }]) {
    const rocket = createRocket(TEAM_LIVERIES[team]);
    group.add(rocket);
    stage.addShip(rocket);
    return {
      rocket: rocket,
      flat: createTrack(flat),
      deep: createTrack(deep),
      flames: initFlameSystem(rocket, stage, 1),
      trails: createTrails(group, rocket.userData.visualMesh),
      actions: {
        thrust: 0,
        pitchUp: 0,
        pitchDown: 0,
        rollLeft: 0,
        rollRight: 0,
      },
      state: {
        active: true,
        velocity: new THREE.Vector3(),
        health: 100,
        burnSeconds: 0,
      },
      swimmer: splashes.createSwimmer(),
      velocity: new THREE.Vector3(),
      push: new THREE.Vector3(),
      up: new THREE.Vector3(),
    };
  }

  function isInPicture(time) {
    return time < script.BREAKOUT_S;
  }

  // Leads the first ship by as much as the shot needs to get there.
  function createShot([time, right, up]) {
    const from = readPlace(hunter.deep, time, new THREE.Vector3());
    const goal = new THREE.Vector3();
    let seconds = 0;
    for (let i = 0; i < 4; i++) {
      readPlace(leader.deep, time + seconds, goal);
      seconds = goal.distanceTo(from) / SHOT.speed;
    }
    const velocity = goal.sub(from);
    side.crossVectors(velocity, UP).setLength(right);
    velocity
      .add(side)
      .addScaledVector(UP, up)
      .setLength(SHOT.speed * STEP_SECONDS);
    return {
      look: SHOT,
      time: time,
      head: from.addScaledVector(velocity, 3),
      tail: new THREE.Vector3(),
      velocity: velocity,
      isOver: false,
    };
  }

  // Out of the nose of the second ship, the way it points.
  function firePellet(time) {
    const { rocket } = hunter;
    const forward = getRocketForwardVector(rocket, new THREE.Vector3());
    const head = rocket.position.clone().addScaledVector(forward, NOSE_REACH);
    shots.push({
      look: PELLET,
      time: time,
      head: head,
      tail: new THREE.Vector3(),
      velocity: forward.setLength(PELLET.speed * STEP_SECONDS),
      isOver: false,
    });
  }

  // Flies from the second ship to the spire, in a curve that begins the way the
  // ship flies.
  function createMissile() {
    const { from, to } = script.MISSILE;
    const start = readPlace(hunter.deep, from, new THREE.Vector3());
    const ahead = readPlace(hunter.deep, from + 0.3, new THREE.Vector3());
    const goal = new THREE.Vector3().fromArray(
      script.seen([script.SPIRE.right, script.SPIRE.up + 17, script.SPIRE.away])
    );
    const curve = new THREE.QuadraticBezierCurve3(start, ahead, goal);
    return { from: from, to: to, curve: curve, goal: goal, isOver: false };
  }

  function moveMissile(time) {
    const { from, to, curve, goal } = missile;
    if (missile.isOver || time < from) return;
    const share = (time - from) / (to - from);
    if (share >= 1) {
      missile.isOver = true;
      terrain.blast(...goal.toArray().map(Math.floor), CRATER.reach, CRATER);
      effects.explode(goal, 0.85);
      shake = 0.8;
      return;
    }
    const head = curve.getPoint(share, point);
    const tail = curve.getPoint(Math.max(0, share - 0.05), nose);
    const still = side.set(0, 0, 0);
    stage.bolts.add(BOLT.COMET, head, tail, still, 0.8, MISSILE_COLOR, 0.3);
    for (let i = 0; i < 3; i++) {
      target.lerpVectors(tail, head, Math.random());
      stage.particles.emit(
        target.x,
        target.y,
        target.z,
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3,
        MISSILE_SMOKE,
        0.8 + Math.random() * 0.8
      );
    }
  }

  function moveShot(shot, time) {
    const { look, head, tail, velocity } = shot;
    if (shot.isOver || time < shot.time) return;
    head.add(velocity);
    splashes.onProjectileStep(point.copy(head).sub(velocity), head);
    const isHit =
      look === PELLET
        ? flatCave.hit(head)
        : isSolidAt(world, ...head.toArray().map(Math.floor));
    if (isHit) {
      shot.isOver = true;
      effects.spark(head, look.color, 1);
      return;
    }
    tail.copy(velocity).setLength(-look.length).add(head);
    stage.bolts.add(
      BOLT.TRACER,
      head,
      tail,
      velocity,
      look.radius,
      look.color,
      0.5
    );
  }

  function readPlace(route, time, out) {
    route(time, values);
    return out.set(values[0], values[1], values[2]);
  }

  // The nose points along the way and a little to where the engine has to push,
  // because ships keep drifting. In the picture they all lie in its plane, in
  // the cave they lean into their turns.
  function pose(actor, time) {
    const { rocket, velocity, push, up } = actor;
    const { position } = rocket;
    const route = isInPicture(time) ? actor.flat : actor.deep;
    const reach = 0.12;
    readPlace(route, time, position);
    readPlace(route, time + reach, velocity);
    readPlace(route, time - reach, point);
    push
      .copy(velocity)
      .add(point)
      .addScaledVector(position, -2)
      .multiplyScalar(1 / (reach * reach));
    velocity.sub(point).multiplyScalar(1 / (2 * reach));
    nose.copy(velocity).addScaledVector(push, 0.08).normalize();
    up.copy(UP).multiplyScalar(70).addScaledVector(push, 0.9).normalize();
    rocket.scale.setScalar(1);
    if (isInPicture(time)) {
      const near = position.z - FLAT_Z;
      const growth = smoothstep(2, 38, near);
      rocket.scale.setScalar(lerp(script.PICTURE_SCALE, 1, growth));
      up.lerp(TO_CAMERA, smoothstep(14, 0, near));
      position.add(SHIFT);
    }
    if (actor === leader) {
      rollOver(up, time);
      facePlayer(position, up, time);
    }
    side.crossVectors(up, nose).normalize();
    up.crossVectors(nose, side);
    basis.makeBasis(side, up, nose);
    rocket.quaternion.setFromRotationMatrix(basis);
    rocket.updateMatrixWorld(true);
    actor.actions.thrust = clamp01(lerp(0.25, 1, velocity.length() / 110));
  }

  function rollOver(up, time) {
    for (const [from, to] of script.ROLLS) {
      up.applyAxisAngle(nose, Math.PI * 2 * smoothstep(from, to, time));
    }
  }

  // Bows a little, so that the player sees the whole ship and not just its tip.
  function facePlayer(position, up, time) {
    lookAt(time, values);
    const [share, tilt] = values;
    if (share === 0) return;
    toPlayer.copy(camera.position).sub(position).normalize();
    toPlayer.y -= 0.75;
    nose.lerp(toPlayer.normalize(), share).normalize();
    up.lerp(UP, share).applyAxisAngle(nose, tilt);
  }

  function step() {
    steps++;
    const time = steps * STEP_SECONDS;
    stage.bolts.clear();
    for (const shot of shots) moveShot(shot, time);
    moveMissile(time);
    while (pellets.length > 0 && pellets[0] <= time) {
      firePellet(pellets.shift());
    }
    for (const actor of actors) {
      pose(actor, time);
      const { rocket, velocity, state, swimmer, actions } = actor;
      state.velocity
        .copy(velocity)
        .multiplyScalar(STEP_SECONDS / MOVEMENT_SCALE);
      actor.flames(actions, state);
      const speed = smoothstep(30, 110, velocity.length());
      actor.trails.record(time < script.TRAILS_FROM ? 0 : TRAIL * speed);
      swimmer.follow(rocket.position, nose, actions.thrust);
      swimmer.crossFall(rocket.position);
    }
    if (!isInPicture(time)) {
      cameraSwimmer.crossFall(camera.position);
      slipstream.update(leader.rocket, leader.state.velocity);
      splashes.update([camera.position]);
    }
    debris.update();
    collapse.update();
  }

  // What the player sees at this moment, without the ship that breaks out.
  function takePicture() {
    leader.rocket.visible = false;
    stage.render();
    leader.rocket.visible = true;
    const { width, height } = stage.frame.target;
    const pixels = new Uint16Array(width * height * 4);
    stage.renderer.readRenderTargetPixels(
      stage.frame.target,
      0,
      0,
      width,
      height,
      pixels
    );
    const picture = new THREE.DataTexture(
      pixels,
      width,
      height,
      THREE.RGBAFormat,
      THREE.HalfFloatType
    );
    picture.minFilter = THREE.LinearFilter;
    picture.magFilter = THREE.LinearFilter;
    picture.wrapS = THREE.MirroredRepeatWrapping;
    picture.wrapT = THREE.MirroredRepeatWrapping;
    picture.needsUpdate = true;
    return picture;
  }

  // Where the ship hits the screen, from its middle.
  function findHit() {
    readPlace(leader.deep, script.BREAKOUT_S, point);
    return [point.x - script.EYE[0], point.y - script.EYE[1]];
  }

  function crackScreen() {
    cracks = createCracks(findHit());
    cracks.mesh.position.fromArray(script.EYE).add(SHIFT);
    cracks.mesh.position.z -= script.SCREEN_AWAY;
    group.add(cracks.mesh);
    shake = 0.7;
  }

  // How high the picture is as far away as the screen.
  function seenHeight() {
    return 2 * script.SCREEN_AWAY * Math.tan((camera.fov * Math.PI) / 360);
  }

  function breakScreen() {
    screenHeight = seenHeight();
    const hit = findHit();
    screen = createScreen(uniforms, {
      picture: takePicture(),
      brightness: EXPOSURE.picture / EXPOSURE.cave,
      width: screenHeight * camera.aspect,
      height: screenHeight,
      hit: hit,
    });
    screen.mesh.position.fromArray(script.EYE);
    screen.mesh.position.z -= script.SCREEN_AWAY;
    group.add(screen.mesh);
    cracks.mesh.visible = false;
    keyLight.intensity = KEY_LIGHT.strength;
    shake = 1;
    impactFrames = IMPACT_FRAMES;
    stage.lights.flash(point, SCREEN_LIGHT, 5, 60, 0.4);
    effects.spark(point, SCREEN_SPARKS, 1);
  }

  function moveCamera() {
    cameraAt(t, values);
    const { position, up } = camera;
    position.set(values[0], values[1], values[2]);
    target.set(values[3], values[4], values[5]);
    camera.fov = values[6];
    up.copy(UP);
    const share = smoothstep(...script.CAMERA_JOINS, s);
    if (share > 0) joinHunt(position, up, share);
    position.x += Math.sin(t * 83) * shake * 0.25;
    position.y += Math.sin(t * 71 + 1) * shake * 0.25;
    if (isInPicture(s)) {
      position.add(SHIFT);
      target.add(SHIFT);
    }
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // Flies the round behind the ships and leans a little into its turns.
  function joinHunt(position, up, share) {
    const time = s - script.JOIN_S - script.CAMERA_BEHIND;
    const reach = 0.15;
    const before = readRound(time - reach, side);
    const after = readRound(time + reach, nose);
    const here = readRound(time, point);
    toPlayer.copy(before).add(after).addScaledVector(here, -2);
    toPlayer.multiplyScalar(CAMERA_LEAN / (reach * reach));
    up.multiplyScalar(70).addScaledVector(toPlayer, share).normalize();
    here.y += 3.5;
    position.lerp(here, share);
    const ahead = readRound(time + 0.62, nose);
    ahead.y += 1.5;
    target.lerp(ahead, share);
  }

  function howDark() {
    const { from, to } = script.DARK;
    return smoothstep(...from, s) * (1 - smoothstep(...to, s));
  }

  function readRound(time, out) {
    script.roundAt(time, values);
    return out.set(values[0], values[1], values[2]);
  }

  function advance(seconds) {
    const elapsed = seconds * paceAt(t);
    if (!cracks && s + elapsed >= script.BUMP_S) crackScreen();
    if (isInPicture(s) && !isInPicture(s + elapsed)) breakScreen();
    t += seconds;
    s += elapsed;
    while ((steps + 1) * STEP_SECONDS <= s) step();
    shake *= 0.9;
    moveCamera();
    for (const actor of actors) {
      pose(actor, s);
      actor.trails.draw();
    }
    stage.bolts.upload(s / STEP_SECONDS - steps);
    collapse.draw(s / STEP_SECONDS - steps);
    if (cracks) cracks.show(s - script.BUMP_S);
    if (screen) {
      screen.show(s - script.BREAKOUT_S, seenHeight() / screenHeight);
    }
    stage.update(START_TIME + s, elapsed, t * 1000);
    view.picture.exposure = isInPicture(s)
      ? EXPOSURE.picture
      : EXPOSURE.cave * (1 + script.DARK.by * howDark());
    view.picture.impactFrame = impactFrames > 0 ? 1 : 0;
    view.picture.rush = RUSH * smoothstep(...script.CAMERA_JOINS, s);
    impactFrames--;
  }

  // Lets the level of detail settle.
  moveCamera();
  for (let i = 0; i < 40; i++) stage.update(START_TIME, 0.1, i * 200);

  return advance;
}
